/**
 * Aptos Connector
 *
 * Reads Aptos state from a fullnode's REST API (`/v1`) with `fetch`:
 * ledger info (`GET /`), blocks (`/blocks/by_height/{h}`, `/blocks/by_version/{v}`),
 * transactions (`/transactions`, `/transactions/by_hash/{hash}`) and the readiness
 * check (`/-/healthy`). Subscriptions poll the ledger info and walk the block
 * heights since the last poll (Aptos block heights are contiguous).
 */

import {
  BaseConnector,
  ChainConnectorConfig,
  BlockData,
  TransactionData,
  EventData,
  ChainStateData,
  BlockStreamCallback,
  TransactionStreamCallback,
  EventStreamCallback,
  StateChangeCallback
} from './base-connector';

// ---------------------------------------------------------------------------
// Aptos REST response shapes (only the fields this connector reads).
// All u64 values are JSON strings.
// ---------------------------------------------------------------------------

interface AptosLedgerInfo {
  chain_id: number;
  ledger_version: string;
  ledger_timestamp: string;
  block_height: string;
}

interface AptosError {
  message?: string;
  error_code?: string;
}

interface AptosEvent {
  guid: { creation_number: string; account_address: string };
  sequence_number: string;
  type: string;
  data: Record<string, unknown>;
}

interface AptosPayload {
  type: string;
  function?: string;
  type_arguments?: string[];
  arguments?: unknown[];
}

interface AptosTransaction {
  type: string;
  hash: string;
  version?: string;
  success?: boolean;
  vm_status?: string;
  gas_used?: string;
  gas_unit_price?: string;
  sender?: string;
  payload?: AptosPayload;
  events?: AptosEvent[];
  timestamp?: string;
  /** block_metadata_transaction only */
  proposer?: string;
}

interface AptosBlock {
  block_height: string;
  block_hash: string;
  block_timestamp: string;
  first_version: string;
  last_version: string;
  transactions?: AptosTransaction[];
}

interface PollSubscription {
  kind: 'blocks' | 'transactions' | 'events' | 'state';
  onBlock?: BlockStreamCallback;
  onTransaction?: TransactionStreamCallback;
  onEvent?: EventStreamCallback;
  contractAddresses?: Set<string>;
  onState?: StateChangeCallback;
}

interface DecodedBlock {
  block: BlockData;
  transactions: TransactionData[];
  events: EventData[];
}

/** Aptos chain id (ledger info `chain_id`) each chain name must report. */
const EXPECTED_CHAIN_IDS: Record<string, number> = {
  aptos: 1,
  'aptos-testnet': 2
};

/**
 * Entry functions that move coins or fungible assets, and the argument positions of
 * the recipient and the amount. Other entry functions report the called module's
 * address as `toAddress` and a value of 0.
 */
const TRANSFER_FUNCTIONS: Record<string, { to: number; amount: number }> = {
  '0x1::aptos_account::transfer': { to: 0, amount: 1 },
  '0x1::aptos_account::transfer_coins': { to: 0, amount: 1 },
  '0x1::coin::transfer': { to: 0, amount: 1 },
  '0x1::aptos_account::transfer_fungible_assets': { to: 1, amount: 2 },
  '0x1::primary_fungible_store::transfer': { to: 1, amount: 2 }
};

const REQUEST_TIMEOUT_MS = 10_000;
/** Aptos produces several blocks a second; polling every second delivers them in small batches. */
const DEFAULT_POLL_INTERVAL_MS = 1_000;
/** Upper bound on blocks fetched per poll, so a long pause does not flood the node. */
const MAX_BLOCKS_PER_POLL = 10;
/** How many transactions getChainState() returns from the latest block. */
const MAX_STATE_TRANSACTIONS = 5;
/** Page size for `/transactions` when a block's inline transaction list was truncated. */
const TRANSACTION_PAGE_SIZE = 100;
/** A ledger older than this is reported as degraded (also the `/-/healthy` threshold). */
const MAX_LEDGER_LAG_SECONDS = 30;

export class AptosConnector extends BaseConnector {
  private isConnected = false;
  private networkChainId: number | null = null;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private subscriptions = new Map<string, PollSubscription>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastPolledHeight = 0;
  private nextSubscriptionId = 1;

  constructor(config: ChainConnectorConfig, options: { pollIntervalMs?: number } = {}) {
    super({ ...config, networkType: 'move' });
    this.validateConfig();
    this.baseUrl = AptosConnector.restBase(config.rpcUrl);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  /** Accepts the node URL with or without the `/v1` suffix. */
  private static restBase(rpcUrl: string): string {
    const trimmed = rpcUrl.replace(/\/+$/, '');
    return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
  }

  async connect(): Promise<void> {
    try {
      const ledger = await this.rest<AptosLedgerInfo>('/');
      const expected = EXPECTED_CHAIN_IDS[this.config.chainName.toLowerCase()];

      if (expected !== undefined && ledger.chain_id !== expected) {
        throw new Error(
          `REST API ${this.config.rpcUrl} serves chain id ${ledger.chain_id}, expected ${expected} for ${this.config.chainName}`
        );
      }

      this.networkChainId = ledger.chain_id;
      this.isConnected = true;
      console.log(`[${this.config.chainName}] Connected to chain id ${ledger.chain_id} at height ${ledger.block_height}`);
    } catch (error) {
      this.handleError(error, 'connect');
    }
  }

  async disconnect(): Promise<void> {
    for (const id of Array.from(this.subscriptions.keys())) {
      await this.unsubscribe(id);
    }
    this.isConnected = false;
    this.networkChainId = null;
    console.log(`[${this.config.chainName}] Disconnected`);
  }

  /** The chain id the node reported in its ledger info (1 mainnet, 2 testnet). */
  getNetworkChainId(): number | null {
    return this.networkChainId;
  }

  async getLatestBlock(): Promise<BlockData> {
    this.ensureConnected();

    try {
      const ledger = await this.rest<AptosLedgerInfo>('/');
      return (await this.decodeBlockAt(Number(ledger.block_height))).block;
    } catch (error) {
      this.handleError(error, 'getLatestBlock');
    }
  }

  async getBlockByNumber(blockNumber: number): Promise<BlockData> {
    this.ensureConnected();

    try {
      return (await this.decodeBlockAt(blockNumber)).block;
    } catch (error) {
      this.handleError(error, 'getBlockByNumber');
    }
  }

  async getTransaction(txHash: string): Promise<TransactionData> {
    this.ensureConnected();

    try {
      const tx = await this.rest<AptosTransaction>(`/transactions/by_hash/${encodeURIComponent(txHash)}`);

      if (tx.type === 'pending_transaction' || tx.version === undefined) {
        return { ...this.toTransactionData(tx, 0), status: 'pending' };
      }

      const block = await this.rest<AptosBlock>(`/blocks/by_version/${tx.version}`);
      return {
        ...this.toTransactionData(tx, Number(block.block_height)),
        transactionIndex: Number(BigInt(tx.version) - BigInt(block.first_version))
      };
    } catch (error) {
      this.handleError(error, 'getTransaction');
    }
  }

  async getChainState(): Promise<ChainStateData> {
    this.ensureConnected();

    try {
      const ledger = await this.rest<AptosLedgerInfo>('/');
      const decoded = await this.decodeBlockAt(Number(ledger.block_height));
      return this.toChainState(decoded, this.ledgerLagSeconds(ledger) > MAX_LEDGER_LAG_SECONDS, MAX_STATE_TRANSACTIONS);
    } catch (error) {
      this.handleError(error, 'getChainState');
    }
  }

  /** Uses the node's readiness check: 200 only when its ledger is at most 30 s behind. */
  async isHealthy(): Promise<boolean> {
    try {
      if (!this.isConnected) {
        await this.connect();
      }

      await this.rest<{ message: string }>(`/-/healthy?duration_secs=${MAX_LEDGER_LAG_SECONDS}`);
      return true;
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

  /** Streams committed user transactions with their outcome. */
  async subscribeToTransactions(callback: TransactionStreamCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'transactions', onTransaction: callback });
  }

  /**
   * Streams events emitted by user transactions. `contractAddresses` filters on the
   * address of the module that defines the event type (`0x1` for `0x1::coin::...`).
   */
  async subscribeToEvents(callback: EventStreamCallback, contractAddresses?: string[]): Promise<string> {
    const filter = contractAddresses?.length
      ? new Set(contractAddresses.map(address => AptosConnector.normalizeAddress(address)))
      : undefined;
    return this.addPollSubscription({ kind: 'events', onEvent: callback, contractAddresses: filter });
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

    const id = `aptos_${subscription.kind}_${this.nextSubscriptionId++}`;
    const startPoller = this.subscriptions.size === 0;
    this.subscriptions.set(id, subscription);
    this.addSubscription(id);

    if (startPoller) {
      const ledger = await this.rest<AptosLedgerInfo>('/');
      this.lastPolledHeight = Number(ledger.block_height);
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
      const ledger = await this.rest<AptosLedgerInfo>('/');
      const latest = Number(ledger.block_height);
      const last = Math.min(latest, this.lastPolledHeight + MAX_BLOCKS_PER_POLL);

      for (let height = this.lastPolledHeight + 1; height <= last; height++) {
        if (this.subscriptions.size === 0) {
          return;
        }
        const decoded = await this.decodeBlockAt(height);
        this.lastPolledHeight = height;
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
      if (subscription.onEvent) {
        for (const event of decoded.events) {
          if (!subscription.contractAddresses || subscription.contractAddresses.has(event.contractAddress)) {
            await subscription.onEvent(event);
          }
        }
      }
      if (subscription.onState) {
        await subscription.onState(this.toChainState(decoded, false));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // REST and decoding
  // ---------------------------------------------------------------------------

  private async rest<T>(path: string): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const body = (await response.json().catch(() => undefined)) as T | AptosError | undefined;

    if (!response.ok) {
      const error = (body ?? {}) as AptosError;
      const detail = error.error_code ? `${error.error_code}${error.message ? ` (${error.message})` : ''}` : `HTTP ${response.status}`;
      throw new Error(`GET ${path}: ${detail}`);
    }
    if (body === undefined) {
      throw new Error(`GET ${path}: empty response`);
    }
    return body as T;
  }

  /**
   * The block endpoint may truncate its inline transaction list to the node's page
   * size; the rest is read from `/transactions` so counts cover the whole block.
   */
  private async decodeBlockAt(height: number): Promise<DecodedBlock> {
    const raw = await this.rest<AptosBlock>(`/blocks/by_height/${height}?with_transactions=true`);
    const first = BigInt(raw.first_version);
    const last = BigInt(raw.last_version);
    const all = [...(raw.transactions ?? [])];

    let next = first + BigInt(all.length);
    while (next <= last) {
      const remaining = last - next + BigInt(1);
      const limit = remaining < BigInt(TRANSACTION_PAGE_SIZE) ? Number(remaining) : TRANSACTION_PAGE_SIZE;
      const page = await this.rest<AptosTransaction[]>(`/transactions?start=${next}&limit=${limit}`);
      if (page.length === 0) {
        break;
      }
      all.push(...page);
      next += BigInt(page.length);
    }

    const blockNumber = Number(raw.block_height);
    const timestamp = AptosConnector.secondsOf(raw.block_timestamp);
    const metadata = all.find(tx => tx.type === 'block_metadata_transaction');
    const transactions: TransactionData[] = [];
    const events: EventData[] = [];

    for (const tx of all) {
      if (tx.type !== 'user_transaction') {
        continue;
      }
      const transactionIndex = tx.version !== undefined ? Number(BigInt(tx.version) - first) : transactions.length;
      transactions.push({ ...this.toTransactionData(tx, blockNumber), transactionIndex });
      events.push(...this.toEvents(tx, blockNumber, timestamp));
    }

    return {
      block: {
        blockNumber,
        blockHash: raw.block_hash,
        timestamp,
        transactionCount: transactions.length,
        validator: metadata?.proposer
      },
      transactions,
      events
    };
  }

  private toTransactionData(tx: AptosTransaction, blockNumber: number): TransactionData {
    const { to, value } = this.transferOf(tx.payload);
    return {
      txHash: tx.hash,
      fromAddress: tx.sender ?? '',
      toAddress: to,
      value,
      gasUsed: tx.gas_used !== undefined ? Number(tx.gas_used) : undefined,
      gasPrice: tx.gas_unit_price,
      status: tx.success === undefined ? 'pending' : tx.success ? 'success' : 'failed',
      blockNumber
    };
  }

  /**
   * Recipient and amount for the transfer entry functions in TRANSFER_FUNCTIONS. For
   * any other entry function the recipient is the called module's address and the
   * value is 0; scripts and multisig payloads report neither.
   */
  private transferOf(payload: AptosPayload | undefined): { to: string; value: string } {
    if (!payload || payload.type !== 'entry_function_payload' || !payload.function) {
      return { to: '', value: '0' };
    }

    const transfer = TRANSFER_FUNCTIONS[payload.function];
    const args = payload.arguments ?? [];
    if (transfer && typeof args[transfer.to] === 'string' && typeof args[transfer.amount] === 'string') {
      return { to: args[transfer.to] as string, value: args[transfer.amount] as string };
    }

    return { to: payload.function.split('::')[0], value: '0' };
  }

  private toEvents(tx: AptosTransaction, blockNumber: number, timestamp: number): EventData[] {
    return (tx.events ?? []).map((event, index) => {
      const moduleAddress = AptosConnector.normalizeAddress(event.type.split('::')[0]);
      const structName = event.type.split('<')[0].split('::').pop() ?? event.type;
      return {
        eventId: `${tx.hash}-${index}`,
        contractAddress: moduleAddress,
        eventName: structName,
        eventSignature: event.type,
        blockNumber,
        transactionHash: tx.hash,
        logIndex: index,
        timestamp,
        data: event.data,
        topics: [event.type]
      };
    });
  }

  /** `0x0001` and `0x1` name the same account; compare without leading zeros, lower case. */
  private static normalizeAddress(address: string): string {
    const hex = address.toLowerCase().replace(/^0x/, '').replace(/^0+(?=.)/, '');
    return `0x${hex}`;
  }

  /** Aptos timestamps are microseconds as strings. */
  private static secondsOf(microseconds: string): number {
    return Number(BigInt(microseconds) / BigInt(1_000_000));
  }

  private ledgerLagSeconds(ledger: AptosLedgerInfo): number {
    return Math.floor(Date.now() / 1000) - AptosConnector.secondsOf(ledger.ledger_timestamp);
  }

  private toChainState(decoded: DecodedBlock, degraded: boolean, maxTransactions?: number): ChainStateData {
    const transactions =
      maxTransactions === undefined ? decoded.transactions : decoded.transactions.slice(0, maxTransactions);
    const included = new Set(transactions.map(tx => tx.txHash));

    return {
      chainId: this.config.chainId,
      caip2: this.config.caip2,
      chainName: this.config.chainName,
      blockData: decoded.block,
      transactions,
      events: decoded.events.filter(event => included.has(event.transactionHash)),
      networkHealth: degraded ? 'degraded' : 'healthy',
      lastSyncedBlock: decoded.block.blockNumber
    };
  }

  private ensureConnected(): void {
    if (!this.isConnected) {
      throw new Error(`Not connected to ${this.config.chainName}`);
    }
  }
}
