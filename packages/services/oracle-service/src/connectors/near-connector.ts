/**
 * NEAR Protocol Connector
 *
 * Reads NEAR state over JSON-RPC (`status`, `block`, `chunk`, `tx`) with `fetch`.
 * Subscriptions poll the latest final block and walk back through `prev_hash`,
 * because NEAR block heights are not contiguous.
 */

import {
  BaseConnector,
  ChainConnectorConfig,
  BlockData,
  TransactionData,
  ChainStateData,
  BlockStreamCallback,
  TransactionStreamCallback,
  EventStreamCallback,
  StateChangeCallback
} from './base-connector';

// ---------------------------------------------------------------------------
// NEAR JSON-RPC response shapes (only the fields this connector reads)
// ---------------------------------------------------------------------------

interface NearRpcEnvelope<T> {
  result?: T;
  error?: { name?: string; cause?: { name?: string }; message?: string; data?: unknown };
}

interface NearStatus {
  chain_id: string;
  sync_info: {
    latest_block_height: number;
    latest_block_hash: string;
    latest_block_time: string;
    syncing: boolean;
  };
}

interface NearChunkHeader {
  chunk_hash: string;
  shard_id: number;
  height_included: number;
}

interface NearBlock {
  author: string;
  header: {
    height: number;
    hash: string;
    prev_hash: string;
    timestamp: number;
    timestamp_nanosec?: string;
  };
  chunks: NearChunkHeader[];
}

type NearAction = string | Record<string, { deposit?: string } | undefined>;

interface NearChunkTransaction {
  hash: string;
  signer_id: string;
  receiver_id: string;
  actions?: NearAction[];
}

interface NearChunk {
  header: NearChunkHeader;
  transactions: NearChunkTransaction[];
}

interface NearOutcome {
  gas_burnt: number;
}

interface NearTxResult {
  status?: Record<string, unknown> | string;
  transaction: NearChunkTransaction;
  transaction_outcome?: { block_hash: string; outcome: NearOutcome };
  receipts_outcome?: { outcome: NearOutcome }[];
}

interface PollSubscription {
  kind: 'blocks' | 'transactions' | 'events' | 'state';
  onBlock?: BlockStreamCallback;
  onTransaction?: TransactionStreamCallback;
  onState?: StateChangeCallback;
}

interface DecodedBlock {
  block: BlockData;
  transactions: TransactionData[];
}

/** NEAR network id (`status.chain_id`) each chain name must report. */
const EXPECTED_NETWORK_IDS: Record<string, string> = {
  near: 'mainnet',
  'near-testnet': 'testnet'
};

const REQUEST_TIMEOUT_MS = 10_000;
/** Final blocks arrive about once a second; polling every two seconds delivers them in small batches. */
const DEFAULT_POLL_INTERVAL_MS = 2_000;
/** Upper bound on blocks walked back per poll, so a long pause does not flood the node. */
const MAX_BLOCKS_PER_POLL = 10;
/** How many transactions getChainState() returns from the latest block. */
const MAX_STATE_TRANSACTIONS = 5;

export class NEARConnector extends BaseConnector {
  private isConnected = false;
  private networkId: string | null = null;
  private readonly pollIntervalMs: number;
  private subscriptions = new Map<string, PollSubscription>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastPolledHeight = 0;
  private nextSubscriptionId = 1;
  private nextRequestId = 1;

  constructor(config: ChainConnectorConfig, options: { pollIntervalMs?: number } = {}) {
    super({ ...config, networkType: 'near' });
    this.validateConfig();
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  async connect(): Promise<void> {
    try {
      const status = await this.rpc<NearStatus>('status', []);
      const expected = EXPECTED_NETWORK_IDS[this.config.chainName.toLowerCase()];

      if (expected && status.chain_id !== expected) {
        throw new Error(
          `RPC ${this.config.rpcUrl} serves "${status.chain_id}", expected "${expected}" for ${this.config.chainName}`
        );
      }

      this.networkId = status.chain_id;
      this.isConnected = true;
      console.log(`[${this.config.chainName}] Connected to ${status.chain_id} at height ${status.sync_info.latest_block_height}`);
    } catch (error) {
      this.handleError(error, 'connect');
    }
  }

  async disconnect(): Promise<void> {
    for (const id of Array.from(this.subscriptions.keys())) {
      await this.unsubscribe(id);
    }
    this.isConnected = false;
    this.networkId = null;
    console.log(`[${this.config.chainName}] Disconnected`);
  }

  /** The network the RPC reported in `status.chain_id` (`mainnet`, `testnet`, ...). */
  getNetworkId(): string | null {
    return this.networkId;
  }

  async getLatestBlock(): Promise<BlockData> {
    this.ensureConnected();

    try {
      return (await this.decodeBlock({ finality: 'final' })).block;
    } catch (error) {
      this.handleError(error, 'getLatestBlock');
    }
  }

  async getBlockByNumber(blockNumber: number): Promise<BlockData> {
    this.ensureConnected();

    try {
      return (await this.decodeBlock({ block_id: blockNumber })).block;
    } catch (error) {
      this.handleError(error, 'getBlockByNumber');
    }
  }

  /**
   * NEAR looks transactions up by hash and signer, so pass the signer account id
   * as the second argument (the shared connector interface only carries the hash).
   */
  async getTransaction(txHash: string, senderAccountId?: string): Promise<TransactionData> {
    this.ensureConnected();

    try {
      if (!senderAccountId) {
        throw new Error('NEAR transaction lookup needs the sender account id: getTransaction(hash, sender)');
      }

      const tx = await this.rpc<NearTxResult>('tx', {
        tx_hash: txHash,
        sender_account_id: senderAccountId,
        wait_until: 'NONE'
      });

      let blockNumber = 0;
      if (tx.transaction_outcome) {
        const block = await this.rpc<NearBlock>('block', { block_id: tx.transaction_outcome.block_hash });
        blockNumber = block.header.height;
      }

      const outcomes = [tx.transaction_outcome, ...(tx.receipts_outcome ?? [])];
      const gasUsed = outcomes.reduce((sum, outcome) => sum + (outcome?.outcome.gas_burnt ?? 0), 0);

      return {
        ...this.toTransactionData(tx.transaction, blockNumber),
        gasUsed,
        status: this.statusOf(tx.status)
      };
    } catch (error) {
      this.handleError(error, 'getTransaction');
    }
  }

  async getChainState(): Promise<ChainStateData> {
    this.ensureConnected();

    try {
      const [status, decoded] = await Promise.all([
        this.rpc<NearStatus>('status', []),
        this.decodeBlock({ finality: 'final' })
      ]);
      return this.toChainState(decoded, status.sync_info.syncing, MAX_STATE_TRANSACTIONS);
    } catch (error) {
      this.handleError(error, 'getChainState');
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      if (!this.isConnected) {
        await this.connect();
      }

      const status = await this.rpc<NearStatus>('status', []);
      return !status.sync_info.syncing;
    } catch (error) {
      console.warn(`[${this.config.chainName}] Health check failed:`, String(error));
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Streaming: one poller per connector, shared by all subscriptions
  // ---------------------------------------------------------------------------

  async subscribeToBlocks(callback: BlockStreamCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'blocks', onBlock: callback });
  }

  /**
   * Streams transactions as they are included in chunks. Their outcome is not known
   * yet at that point, so they arrive with status `pending`; use getTransaction() for
   * the result.
   */
  async subscribeToTransactions(callback: TransactionStreamCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'transactions', onTransaction: callback });
  }

  /**
   * NEAR events (NEP-297 `EVENT_JSON` logs) live in receipt outcomes, which the block
   * and chunk RPCs do not return. The subscription is registered so callers can treat
   * all connectors alike, but it delivers nothing yet.
   */
  async subscribeToEvents(_callback: EventStreamCallback, _contractAddresses?: string[]): Promise<string> {
    console.warn(`[${this.config.chainName}] Event streaming is not available for NEAR yet; no events will be delivered`);
    return this.addPollSubscription({ kind: 'events' });
  }

  async subscribeToStateChanges(callback: StateChangeCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'state', onState: callback });
  }

  async unsubscribe(subscriptionId: string): Promise<void> {
    this.subscriptions.delete(subscriptionId);
    this.removeSubscription(subscriptionId);

    if (this.subscriptions.size === 0 && this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async addPollSubscription(subscription: PollSubscription): Promise<string> {
    this.ensureConnected();

    const id = `near_${subscription.kind}_${this.nextSubscriptionId++}`;
    const startPoller = this.subscriptions.size === 0;
    this.subscriptions.set(id, subscription);
    this.addSubscription(id);

    if (startPoller) {
      const latest = await this.rpc<NearBlock>('block', { finality: 'final' });
      this.lastPolledHeight = latest.header.height;
      this.schedulePoll();
    }

    return id;
  }

  private schedulePoll(): void {
    this.pollTimer = setTimeout(() => {
      void this.poll().finally(() => {
        if (this.subscriptions.size > 0) {
          this.schedulePoll();
        }
      });
    }, this.pollIntervalMs);
  }

  private async poll(): Promise<void> {
    try {
      const needsBlockData = Array.from(this.subscriptions.values()).some(s => s.kind !== 'events');
      if (!needsBlockData) {
        return;
      }

      // Walk back from the latest final block to the last one delivered.
      const pending: NearBlock[] = [];
      let current = await this.rpc<NearBlock>('block', { finality: 'final' });
      while (current.header.height > this.lastPolledHeight && pending.length < MAX_BLOCKS_PER_POLL) {
        pending.unshift(current);
        if (current.header.height - 1 <= this.lastPolledHeight) {
          break;
        }
        current = await this.rpc<NearBlock>('block', { block_id: current.header.prev_hash });
      }

      for (const raw of pending) {
        if (this.subscriptions.size === 0) {
          return;
        }
        const decoded = await this.decodeRawBlock(raw);
        this.lastPolledHeight = raw.header.height;
        await this.dispatch(decoded);
      }
    } catch (error) {
      console.warn(`[${this.config.chainName}] Block poll failed:`, String(error));
    }
  }

  private async dispatch(decoded: DecodedBlock): Promise<void> {
    for (const subscription of Array.from(this.subscriptions.values())) {
      if (subscription.onBlock) {
        await subscription.onBlock(decoded.block);
      }
      if (subscription.onTransaction) {
        for (const tx of decoded.transactions) {
          await subscription.onTransaction(tx);
        }
      }
      if (subscription.onState) {
        await subscription.onState(this.toChainState(decoded, false));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // RPC and decoding
  // ---------------------------------------------------------------------------

  private async rpc<T>(method: string, params: unknown): Promise<T> {
    const response = await fetch(this.config.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: this.nextRequestId++, method, params }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const body = (await response.json().catch(() => ({}))) as NearRpcEnvelope<T>;

    if (body.error) {
      const name = body.error.cause?.name ?? body.error.name ?? 'error';
      const detail = typeof body.error.data === 'string' ? body.error.data : body.error.message ?? '';
      throw new Error(`${method}: ${name}${detail ? ` (${detail})` : ''}`);
    }
    if (!response.ok || body.result === undefined) {
      throw new Error(`${method}: HTTP ${response.status}`);
    }
    return body.result;
  }

  private async decodeBlock(blockParams: { finality: 'final' } | { block_id: number | string }): Promise<DecodedBlock> {
    return this.decodeRawBlock(await this.rpc<NearBlock>('block', blockParams));
  }

  /**
   * Transactions live in chunks, so the count and list come from one `chunk` call per
   * shard whose chunk was produced in this block (older chunks carried forward hold
   * transactions already counted).
   */
  private async decodeRawBlock(raw: NearBlock): Promise<DecodedBlock> {
    const newChunks = raw.chunks.filter(chunk => chunk.height_included === raw.header.height);
    const chunks = await Promise.all(
      newChunks.map(chunk => this.rpc<NearChunk>('chunk', { chunk_id: chunk.chunk_hash }))
    );

    const transactions = chunks
      .flatMap(chunk => chunk.transactions)
      .map((tx, index) => ({ ...this.toTransactionData(tx, raw.header.height), transactionIndex: index }));

    return {
      block: {
        blockNumber: raw.header.height,
        blockHash: raw.header.hash,
        parentHash: raw.header.prev_hash,
        timestamp: this.secondsOf(raw.header),
        transactionCount: transactions.length,
        validator: raw.author
      },
      transactions
    };
  }

  private toTransactionData(tx: NearChunkTransaction, blockNumber: number): TransactionData {
    return {
      txHash: tx.hash,
      fromAddress: tx.signer_id,
      toAddress: tx.receiver_id,
      value: this.depositOf(tx.actions ?? []),
      status: 'pending',
      blockNumber
    };
  }

  /** Total yoctoNEAR attached by Transfer and FunctionCall actions. */
  private depositOf(actions: NearAction[]): string {
    let total = BigInt(0);
    for (const action of actions) {
      if (typeof action === 'string') {
        continue;
      }
      for (const body of Object.values(action)) {
        if (body?.deposit) {
          total += BigInt(body.deposit);
        }
      }
    }
    return total.toString();
  }

  private statusOf(status: NearTxResult['status']): TransactionData['status'] {
    if (status && typeof status === 'object') {
      if ('Failure' in status) {
        return 'failed';
      }
      if ('SuccessValue' in status || 'SuccessReceiptId' in status) {
        return 'success';
      }
    }
    return 'pending';
  }

  /** Block time in seconds; `timestamp_nanosec` is a string because the number overflows a double. */
  private secondsOf(header: NearBlock['header']): number {
    if (header.timestamp_nanosec) {
      return Number(BigInt(header.timestamp_nanosec) / BigInt(1_000_000_000));
    }
    return Math.floor(header.timestamp / 1e9);
  }

  private toChainState(decoded: DecodedBlock, syncing: boolean, maxTransactions?: number): ChainStateData {
    return {
      chainId: this.config.chainId,
      caip2: this.config.caip2,
      chainName: this.config.chainName,
      blockData: decoded.block,
      transactions: maxTransactions === undefined ? decoded.transactions : decoded.transactions.slice(0, maxTransactions),
      events: [],
      networkHealth: syncing ? 'degraded' : 'healthy',
      lastSyncedBlock: decoded.block.blockNumber
    };
  }

  private ensureConnected(): void {
    if (!this.isConnected) {
      throw new Error(`Not connected to ${this.config.chainName}`);
    }
  }
}
