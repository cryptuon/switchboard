/**
 * Cosmos SDK-based Blockchain Connector
 *
 * Handles Cosmos, Terra, Celestia and other CometBFT (Tendermint) based chains.
 * Reads go to the node's CometBFT RPC (`/status`, `/block`, `/block_results`, `/tx`)
 * with `fetch`; subscriptions poll `/status` for new heights.
 */

import { createHash } from 'crypto';
import {
  BaseConnector,
  ChainConnectorConfig,
  BlockData,
  TransactionData,
  ChainStateData,
  EventData,
  BlockStreamCallback,
  TransactionStreamCallback,
  EventStreamCallback,
  StateChangeCallback
} from './base-connector';

// ---------------------------------------------------------------------------
// CometBFT RPC response shapes (only the fields this connector reads)
// ---------------------------------------------------------------------------

interface CometRpcEnvelope<T> {
  result?: T;
  error?: { code: number; message: string; data?: string };
}

interface CometStatus {
  node_info: { network: string };
  sync_info: {
    latest_block_height: string;
    latest_block_hash: string;
    latest_block_time: string;
    catching_up: boolean;
  };
}

interface CometBlock {
  block_id: { hash: string };
  block: {
    header: {
      chain_id: string;
      height: string;
      time: string;
      last_block_id: { hash: string };
      proposer_address: string;
    };
    data: { txs: string[] | null };
  };
}

interface CometEventAttribute {
  key: string;
  value: string;
}

interface CometEvent {
  type: string;
  attributes: CometEventAttribute[] | null;
}

interface CometTxResult {
  code: number | string;
  gas_used: string;
  events: CometEvent[] | null;
}

interface CometBlockResults {
  height: string;
  txs_results: CometTxResult[] | null;
}

interface CometTx {
  hash: string;
  height: string;
  index: number;
  tx_result: CometTxResult;
}

interface PollSubscription {
  kind: 'blocks' | 'transactions' | 'events' | 'state';
  onBlock?: BlockStreamCallback;
  onTransaction?: TransactionStreamCallback;
  onEvent?: EventStreamCallback;
  onState?: StateChangeCallback;
  contractAddresses?: string[];
}

interface DecodedBlock {
  block: BlockData;
  transactions: TransactionData[];
  events: EventData[];
}

/** Known CometBFT network ids (`node_info.network`) per chain name. */
const EXPECTED_NETWORK_IDS: Record<string, string> = {
  cosmos: 'cosmoshub-4',
  terra: 'phoenix-1',
  celestia: 'celestia'
};

const REQUEST_TIMEOUT_MS = 10_000;
/** Cosmos SDK chains produce a block about every 6 seconds. */
const DEFAULT_POLL_INTERVAL_MS = 6_000;
/** Upper bound on blocks fetched per poll, so a long pause does not flood the node. */
const MAX_BLOCKS_PER_POLL = 10;
/** How many transactions getChainState() returns from the latest block. */
const MAX_STATE_TRANSACTIONS = 5;

export class CosmosConnector extends BaseConnector {
  private isConnected = false;
  private networkId: string | null = null;
  private readonly pollIntervalMs: number;
  private subscriptions = new Map<string, PollSubscription>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastPolledHeight = 0;
  private nextSubscriptionId = 1;

  constructor(config: ChainConnectorConfig, options: { pollIntervalMs?: number } = {}) {
    super({ ...config, networkType: 'cosmos' });
    this.validateConfig();
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  async connect(): Promise<void> {
    try {
      const status = await this.rpc<CometStatus>('status');
      const network = status.node_info.network;
      const expected = this.getCosmosChainId();

      if (expected && network !== expected) {
        throw new Error(
          `RPC ${this.config.rpcUrl} serves network "${network}", expected "${expected}" for ${this.config.chainName}`
        );
      }

      this.networkId = network;
      this.isConnected = true;
      console.log(`[${this.config.chainName}] Connected to ${network} at height ${status.sync_info.latest_block_height}`);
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

  /** The CometBFT network id reported by the node (for example `cosmoshub-4`). */
  getNetworkId(): string | null {
    return this.networkId;
  }

  async getLatestBlock(): Promise<BlockData> {
    this.ensureConnected();

    try {
      return this.toBlockData(await this.rpc<CometBlock>('block'));
    } catch (error) {
      this.handleError(error, 'getLatestBlock');
    }
  }

  async getBlockByNumber(blockNumber: number): Promise<BlockData> {
    this.ensureConnected();

    try {
      return this.toBlockData(await this.rpc<CometBlock>('block', { height: String(blockNumber) }));
    } catch (error) {
      this.handleError(error, 'getBlockByNumber');
    }
  }

  async getTransaction(txHash: string): Promise<TransactionData> {
    this.ensureConnected();

    try {
      const hash = txHash.startsWith('0x') ? txHash.slice(2) : txHash;
      const tx = await this.rpc<CometTx>('tx', { hash: `0x${hash.toUpperCase()}` });
      return this.toTransactionData(tx.hash, Number(tx.height), tx.index, tx.tx_result);
    } catch (error) {
      this.handleError(error, 'getTransaction');
    }
  }

  async getChainState(): Promise<ChainStateData> {
    this.ensureConnected();

    try {
      const status = await this.rpc<CometStatus>('status');
      const height = Number(status.sync_info.latest_block_height);
      const decoded = await this.decodeBlock(height);
      return this.toChainState(decoded, status.sync_info.catching_up, MAX_STATE_TRANSACTIONS);
    } catch (error) {
      this.handleError(error, 'getChainState');
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      if (!this.isConnected) {
        await this.connect();
      }

      const status = await this.rpc<CometStatus>('status');
      return !status.sync_info.catching_up;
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

  async subscribeToTransactions(callback: TransactionStreamCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'transactions', onTransaction: callback });
  }

  /**
   * Streams ABCI events from delivered transactions. `contractAddresses`, when given,
   * keeps only events whose `_contract_address` attribute (CosmWasm) is in the list.
   */
  async subscribeToEvents(callback: EventStreamCallback, contractAddresses?: string[]): Promise<string> {
    return this.addPollSubscription({ kind: 'events', onEvent: callback, contractAddresses });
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

    const id = `cosmos_${subscription.kind}_${this.nextSubscriptionId++}`;
    const startPoller = this.subscriptions.size === 0;
    this.subscriptions.set(id, subscription);
    this.addSubscription(id);

    if (startPoller) {
      const status = await this.rpc<CometStatus>('status');
      this.lastPolledHeight = Number(status.sync_info.latest_block_height);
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
      const status = await this.rpc<CometStatus>('status');
      const latest = Number(status.sync_info.latest_block_height);
      const last = Math.min(latest, this.lastPolledHeight + MAX_BLOCKS_PER_POLL);

      for (let height = this.lastPolledHeight + 1; height <= last; height++) {
        if (this.subscriptions.size === 0) {
          return;
        }
        const decoded = await this.decodeBlock(height);
        this.lastPolledHeight = height;
        await this.dispatch(decoded, status.sync_info.catching_up);
      }
    } catch (error) {
      console.warn(`[${this.config.chainName}] Block poll failed:`, String(error));
    }
  }

  private async dispatch(decoded: DecodedBlock, catchingUp: boolean): Promise<void> {
    for (const subscription of Array.from(this.subscriptions.values())) {
      if (subscription.onBlock) {
        await subscription.onBlock(decoded.block);
      }
      if (subscription.onTransaction) {
        for (const tx of decoded.transactions) {
          await subscription.onTransaction(tx);
        }
      }
      if (subscription.onEvent) {
        const wanted = subscription.contractAddresses;
        for (const event of decoded.events) {
          if (!wanted || wanted.length === 0 || wanted.includes(event.contractAddress)) {
            await subscription.onEvent(event);
          }
        }
      }
      if (subscription.onState) {
        await subscription.onState(this.toChainState(decoded, catchingUp));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // RPC and decoding
  // ---------------------------------------------------------------------------

  private async rpc<T>(method: string, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(method, this.config.rpcUrl.endsWith('/') ? this.config.rpcUrl : `${this.config.rpcUrl}/`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const body = (await response.json().catch(() => ({}))) as CometRpcEnvelope<T>;

    if (body.error) {
      throw new Error(`${method}: ${body.error.message}${body.error.data ? ` (${body.error.data})` : ''}`);
    }
    if (!response.ok || body.result === undefined) {
      throw new Error(`${method}: HTTP ${response.status}`);
    }
    return body.result;
  }

  private toBlockData(response: CometBlock): BlockData {
    const header = response.block.header;
    return {
      blockNumber: Number(header.height),
      blockHash: response.block_id.hash,
      parentHash: header.last_block_id.hash || undefined,
      timestamp: Math.floor(Date.parse(header.time) / 1000),
      transactionCount: response.block.data.txs?.length ?? 0,
      validator: header.proposer_address
    };
  }

  /** Fetches a block and its execution results and pairs each transaction with its result. */
  private async decodeBlock(height: number): Promise<DecodedBlock> {
    const [blockResponse, results] = await Promise.all([
      this.rpc<CometBlock>('block', { height: String(height) }),
      this.rpc<CometBlockResults>('block_results', { height: String(height) })
    ]);

    const block = this.toBlockData(blockResponse);
    const rawTxs = blockResponse.block.data.txs ?? [];
    const txResults = results.txs_results ?? [];
    const transactions: TransactionData[] = [];
    const events: EventData[] = [];

    rawTxs.forEach((rawTx, index) => {
      const txHash = createHash('sha256').update(Buffer.from(rawTx, 'base64')).digest('hex').toUpperCase();
      const result = txResults[index];
      if (!result) {
        return;
      }

      transactions.push(this.toTransactionData(txHash, block.blockNumber, index, result));

      (result.events ?? []).forEach((event, eventIndex) => {
        const data = this.attributesOf(event);
        events.push({
          eventId: `${txHash}-${eventIndex}`,
          contractAddress: data._contract_address ?? '',
          eventName: event.type,
          eventSignature: event.type,
          blockNumber: block.blockNumber,
          transactionHash: txHash,
          logIndex: eventIndex,
          timestamp: block.timestamp,
          data,
          topics: []
        });
      });
    });

    return { block, transactions, events };
  }

  private toTransactionData(txHash: string, height: number, index: number, result: CometTxResult): TransactionData {
    const events = result.events ?? [];
    const transfer = this.messageTransfer(events);
    const message = events.find(event => event.type === 'message' && this.attributesOf(event).sender);
    const transferAttributes = transfer ? this.attributesOf(transfer) : {};
    const messageAttributes = message ? this.attributesOf(message) : {};

    return {
      txHash,
      fromAddress: transferAttributes.sender ?? messageAttributes.sender ?? '',
      toAddress: transferAttributes.recipient ?? '',
      value: transferAttributes.amount ?? '0',
      gasUsed: Number(result.gas_used),
      status: Number(result.code) === 0 ? 'success' : 'failed',
      blockNumber: height,
      transactionIndex: index
    };
  }

  /**
   * The transfer made by the transaction's messages, not the fee payment. The fee
   * transfer is the one whose amount matches the `tx` event's `fee`; a failed
   * transaction has only that one, so it reports no transfer. SDK 0.50+ also tags
   * message events with `msg_index`, which is preferred when present.
   */
  private messageTransfer(events: CometEvent[]): CometEvent | undefined {
    const fee = events.map(event => this.attributesOf(event)).find(attributes => attributes.fee !== undefined)?.fee;
    const transfers = events.filter(event => event.type === 'transfer');
    const feeIndex = fee === undefined ? -1 : transfers.findIndex(event => this.attributesOf(event).amount === fee);
    const messageTransfers = transfers.filter((_, index) => index !== feeIndex);

    return (
      messageTransfers.find(event => 'msg_index' in this.attributesOf(event)) ??
      messageTransfers[messageTransfers.length - 1]
    );
  }

  /**
   * Event attributes as a key/value map. CometBFT 0.37+ returns plain strings;
   * 0.34 nodes return base64 and are not supported here.
   */
  private attributesOf(event: CometEvent): Record<string, string> {
    const attributes: Record<string, string> = {};
    for (const attribute of event.attributes ?? []) {
      if (!(attribute.key in attributes)) {
        attributes[attribute.key] = attribute.value;
      }
    }
    return attributes;
  }

  private toChainState(decoded: DecodedBlock, catchingUp: boolean, maxTransactions?: number): ChainStateData {
    const transactions =
      maxTransactions === undefined ? decoded.transactions : decoded.transactions.slice(0, maxTransactions);
    const included = new Set(transactions.map(tx => tx.txHash));

    return {
      chainId: this.config.chainId,
      chainName: this.config.chainName,
      blockData: decoded.block,
      transactions,
      events: decoded.events.filter(event => included.has(event.transactionHash)),
      networkHealth: catchingUp ? 'degraded' : 'healthy',
      lastSyncedBlock: decoded.block.blockNumber
    };
  }

  private ensureConnected(): void {
    if (!this.isConnected) {
      throw new Error(`Not connected to ${this.config.chainName}`);
    }
  }

  /**
   * The CometBFT network id this chain name should report, or undefined when there
   * is no fixed id (for example `cosmos-testnet`, whose chain id changes between testnets).
   */
  private getCosmosChainId(): string | undefined {
    return EXPECTED_NETWORK_IDS[this.config.chainName.toLowerCase()];
  }
}
