/**
 * Sui Connector
 *
 * Reads Sui state from a GraphQL RPC service (for example
 * `https://graphql.mainnet.sui.io/graphql`) with `fetch`. Sui has no blocks, so a
 * block here is a checkpoint: `blockNumber` is the checkpoint sequence number and
 * `blockHash` its digest. Subscriptions poll the latest checkpoint and walk the
 * sequence numbers since the last poll (checkpoint sequence numbers are contiguous).
 *
 * JSON-RPC is disabled on Sui Foundation full nodes; GraphQL RPC and gRPC replace it.
 * GraphQL needs no client library here, and its subscriptions are not available yet,
 * so streaming is done by polling, as the Aptos connector does.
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
// GraphQL response shapes (only the fields this connector reads).
// UInt53 values are JSON numbers, BigInt values are strings, DateTime is RFC 3339.
// ---------------------------------------------------------------------------

interface GraphQLError {
  message: string;
  extensions?: { code?: string };
}

interface GraphQLResponse<T> {
  data?: T | null;
  errors?: GraphQLError[];
}

interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

interface SuiCheckpointHeader {
  sequenceNumber: number;
  digest: string | null;
  previousCheckpointDigest: string | null;
  timestamp: string | null;
  networkTotalTransactions: number | null;
}

interface SuiEvent {
  sequenceNumber: number;
  contents: { type: { repr: string } | null; json: unknown } | null;
}

interface SuiBalanceChange {
  owner: { address: string } | null;
  amount: string | null;
}

interface SuiTransaction {
  digest: string;
  sender: { address: string } | null;
  gasInput: { gasPrice: string | null } | null;
  kind: { __typename: string } | null;
  effects: {
    status: 'SUCCESS' | 'FAILURE' | null;
    checkpoint: { sequenceNumber: number } | null;
    gasEffects: {
      gasSummary: { computationCost: number; storageCost: number; storageRebate: number } | null;
    } | null;
    balanceChanges: { nodes: SuiBalanceChange[] } | null;
    events: { pageInfo: PageInfo; nodes: SuiEvent[] } | null;
  } | null;
}

interface PollSubscription {
  kind: 'blocks' | 'transactions' | 'events' | 'state';
  onBlock?: BlockStreamCallback;
  onTransaction?: TransactionStreamCallback;
  onEvent?: EventStreamCallback;
  contractAddresses?: Set<string>;
  onState?: StateChangeCallback;
}

interface DecodedCheckpoint {
  block: BlockData;
  transactions: TransactionData[];
  events: EventData[];
}

/**
 * Chain identifier (the genesis checkpoint digest, Base58) each chain name must report.
 * Same values as MAINNET_CHAIN_IDENTIFIER_BASE58 and TESTNET_CHAIN_IDENTIFIER_BASE58 in
 * crates/sui-types/src/digests.rs of MystenLabs/sui.
 */
const EXPECTED_CHAIN_IDENTIFIERS: Record<string, string> = {
  sui: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',
  'sui-testnet': '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD'
};

const REQUEST_TIMEOUT_MS = 10_000;
/** Sui produces several checkpoints a second; polling every second delivers them in small batches. */
const DEFAULT_POLL_INTERVAL_MS = 1_000;
/** Upper bound on checkpoints fetched per poll, so a long pause does not flood the service. */
const MAX_CHECKPOINTS_PER_POLL = 10;
/** How many transactions getChainState() returns from the latest checkpoint. */
const MAX_STATE_TRANSACTIONS = 5;
/** The default maximum page size of the Sui GraphQL service. */
const PAGE_SIZE = 50;
/** Balance changes read per transaction to find the recipient. */
const BALANCE_CHANGE_PAGE_SIZE = 20;
/** A checkpoint older than this is reported as degraded, and makes isHealthy() false. */
const MAX_CHECKPOINT_LAG_SECONDS = 30;

const CHECKPOINT_HEADER = `sequenceNumber digest previousCheckpointDigest timestamp networkTotalTransactions`;

const EVENT_FIELDS = `sequenceNumber contents { type { repr } json }`;

const TRANSACTION_FIELDS = `
  digest
  sender { address }
  gasInput { gasPrice }
  kind { __typename }
  effects {
    status
    checkpoint { sequenceNumber }
    gasEffects { gasSummary { computationCost storageCost storageRebate } }
    balanceChanges(first: ${BALANCE_CHANGE_PAGE_SIZE}) { nodes { owner { address } amount } }
    events(first: ${PAGE_SIZE}) { pageInfo { hasNextPage endCursor } nodes { ${EVENT_FIELDS} } }
  }`;

const QUERY_CHAIN = `query { chainIdentifier checkpoint { sequenceNumber } }`;

const QUERY_LATEST = `query { checkpoint { sequenceNumber timestamp } }`;

/** The checkpoint and, unless it is the genesis checkpoint, the one before it. */
const QUERY_HEADER = `query ($seq: UInt53!, $prev: UInt53!, $hasPrev: Boolean!) {
  checkpoint(sequenceNumber: $seq) { ${CHECKPOINT_HEADER} }
  previous: checkpoint(sequenceNumber: $prev) @include(if: $hasPrev) { networkTotalTransactions }
}`;

const QUERY_CHECKPOINT_TRANSACTIONS = `query ($seq: UInt53!, $after: String) {
  checkpoint(sequenceNumber: $seq) {
    transactions(first: ${PAGE_SIZE}, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { ${TRANSACTION_FIELDS} }
    }
  }
}`;

const QUERY_TRANSACTION = `query ($digest: String!) { transaction(digest: $digest) { ${TRANSACTION_FIELDS} } }`;

const QUERY_MORE_EVENTS = `query ($digest: String!, $after: String) {
  transactionEffects(digest: $digest) {
    events(first: ${PAGE_SIZE}, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${EVENT_FIELDS} } }
  }
}`;

export class SuiConnector extends BaseConnector {
  private isConnected = false;
  private chainIdentifier: string | null = null;
  private readonly endpoint: string;
  private readonly pollIntervalMs: number;
  private subscriptions = new Map<string, PollSubscription>();
  private connectionGeneration = 0;
  private pollStartup: Promise<number> | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private lastPolledSequence = 0;
  private nextSubscriptionId = 1;

  constructor(config: ChainConnectorConfig, options: { pollIntervalMs?: number } = {}) {
    super({ ...config, networkType: 'move' });
    this.validateConfig();
    this.endpoint = SuiConnector.graphqlEndpoint(config.rpcUrl);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  /** Accepts the service URL with or without the `/graphql` path. */
  private static graphqlEndpoint(rpcUrl: string): string {
    const trimmed = rpcUrl.replace(/\/+$/, '');
    return new URL(trimmed).pathname === '/' ? `${trimmed}/graphql` : trimmed;
  }

  async connect(): Promise<void> {
    try {
      const data = await this.query<{ chainIdentifier: string; checkpoint: { sequenceNumber: number } | null }>(
        QUERY_CHAIN
      );
      const expected = EXPECTED_CHAIN_IDENTIFIERS[this.config.chainName.toLowerCase()];

      if (expected !== undefined && data.chainIdentifier !== expected) {
        throw new Error(
          `GraphQL service ${this.config.rpcUrl} serves chain ${data.chainIdentifier}, expected ${expected} for ${this.config.chainName}`
        );
      }

      this.chainIdentifier = data.chainIdentifier;
      this.isConnected = true;
      console.log(
        `[${this.config.chainName}] Connected to chain ${data.chainIdentifier} at checkpoint ${data.checkpoint?.sequenceNumber}`
      );
    } catch (error) {
      this.handleError(error, 'connect');
    }
  }

  async disconnect(): Promise<void> {
    this.connectionGeneration++;
    this.pollStartup = null;
    this.isConnected = false;
    for (const id of Array.from(this.subscriptions.keys())) {
      await this.unsubscribe(id);
    }
    this.chainIdentifier = null;
    console.log(`[${this.config.chainName}] Disconnected`);
  }

  /** The chain identifier the service reported (the genesis checkpoint digest, Base58). */
  getChainIdentifier(): string | null {
    return this.chainIdentifier;
  }

  async getLatestBlock(): Promise<BlockData> {
    this.ensureConnected();

    try {
      const latest = await this.latestCheckpoint();
      return await this.readHeader(latest.sequenceNumber);
    } catch (error) {
      this.handleError(error, 'getLatestBlock');
    }
  }

  async getBlockByNumber(blockNumber: number): Promise<BlockData> {
    this.ensureConnected();

    try {
      return await this.readHeader(blockNumber);
    } catch (error) {
      this.handleError(error, 'getBlockByNumber');
    }
  }

  /**
   * A transaction by digest. `blockNumber` is its checkpoint; a transaction that the
   * service knows but that is not in a checkpoint yet is reported as pending.
   */
  async getTransaction(txHash: string): Promise<TransactionData> {
    this.ensureConnected();

    try {
      const data = await this.query<{ transaction: SuiTransaction | null }>(QUERY_TRANSACTION, { digest: txHash });
      if (!data.transaction) {
        throw new Error(`transaction ${txHash} not found`);
      }

      const tx = data.transaction;
      const checkpoint = tx.effects?.checkpoint?.sequenceNumber;
      if (checkpoint === undefined) {
        return { ...this.toTransactionData(tx, 0), status: 'pending' };
      }
      return this.toTransactionData(tx, checkpoint);
    } catch (error) {
      this.handleError(error, 'getTransaction');
    }
  }

  async getChainState(): Promise<ChainStateData> {
    this.ensureConnected();

    try {
      const latest = await this.latestCheckpoint();
      const decoded = await this.decodeCheckpoint(latest.sequenceNumber);
      const degraded = this.lagSeconds(latest.timestamp) > MAX_CHECKPOINT_LAG_SECONDS;
      return this.toChainState(decoded, degraded, MAX_STATE_TRANSACTIONS);
    } catch (error) {
      this.handleError(error, 'getChainState');
    }
  }

  /** True when the service answers and its latest checkpoint is at most 30 s old. */
  async isHealthy(): Promise<boolean> {
    try {
      if (!this.isConnected) {
        await this.connect();
      }

      const latest = await this.latestCheckpoint();
      const lag = this.lagSeconds(latest.timestamp);
      if (lag > MAX_CHECKPOINT_LAG_SECONDS) {
        console.warn(`[${this.config.chainName}] Latest checkpoint ${latest.sequenceNumber} is ${lag} s old`);
        return false;
      }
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

  /** Streams programmable (user) transactions with their outcome; system transactions are skipped. */
  async subscribeToTransactions(callback: TransactionStreamCallback): Promise<string> {
    return this.addPollSubscription({ kind: 'transactions', onTransaction: callback });
  }

  /**
   * Streams events emitted by programmable transactions. `contractAddresses` filters on
   * the package address of the event type (`0x3` for `0x3::validator::StakingRequestEvent`).
   */
  async subscribeToEvents(callback: EventStreamCallback, contractAddresses?: string[]): Promise<string> {
    const filter = contractAddresses?.length
      ? new Set(contractAddresses.map(address => SuiConnector.normalizeAddress(address)))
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

    const generation = this.connectionGeneration;
    const startup = this.subscriptions.size === 0
      ? (this.pollStartup ??= this.latestCheckpoint().then(checkpoint => checkpoint.sequenceNumber))
      : null;

    try {
      const baseline = startup === null ? null : await startup;
      this.ensureConnected();
      if (generation !== this.connectionGeneration) {
        throw new Error('Connection changed while starting Sui polling');
      }

      const id = `sui_${subscription.kind}_${this.nextSubscriptionId++}`;
      const startPoller = this.subscriptions.size === 0;
      this.subscriptions.set(id, subscription);
      this.addSubscription(id);

      if (startPoller && baseline !== null) {
        this.lastPolledSequence = baseline;
        this.schedulePoll();
      }

      return id;
    } finally {
      if (startup !== null && this.pollStartup === startup) {
        this.pollStartup = null;
      }
    }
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
      const latest = (await this.latestCheckpoint()).sequenceNumber;
      const last = Math.min(latest, this.lastPolledSequence + MAX_CHECKPOINTS_PER_POLL);

      for (let sequence = this.lastPolledSequence + 1; sequence <= last; sequence++) {
        if (this.subscriptions.size === 0) {
          return;
        }
        const decoded = await this.decodeCheckpoint(sequence);
        this.lastPolledSequence = sequence;
        await this.dispatch(decoded);
      }
    } catch (error) {
      console.warn(`[${this.config.chainName}] Checkpoint poll failed:`, String(error));
    }
  }

  private async dispatch(decoded: DecodedCheckpoint): Promise<void> {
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
  // GraphQL and decoding
  // ---------------------------------------------------------------------------

  private async query<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    const body = (await response.json().catch(() => undefined)) as GraphQLResponse<T> | undefined;

    if (body?.errors?.length) {
      const detail = body.errors
        .map(error => (error.extensions?.code ? `${error.extensions.code} (${error.message})` : error.message))
        .join('; ');
      throw new Error(`GraphQL: ${detail}`);
    }
    if (!response.ok) {
      throw new Error(`GraphQL: HTTP ${response.status}`);
    }
    if (!body?.data) {
      throw new Error('GraphQL: empty response');
    }
    return body.data;
  }

  private async latestCheckpoint(): Promise<{ sequenceNumber: number; timestamp: string | null }> {
    const data = await this.query<{ checkpoint: { sequenceNumber: number; timestamp: string | null } | null }>(
      QUERY_LATEST
    );
    if (!data.checkpoint) {
      throw new Error('GraphQL: no latest checkpoint');
    }
    return data.checkpoint;
  }

  /**
   * The checkpoint's transaction count is the growth of `networkTotalTransactions` since
   * the previous checkpoint, so it counts every transaction, system ones included, without
   * reading them.
   */
  private async readHeader(sequence: number): Promise<BlockData> {
    const data = await this.query<{
      checkpoint: SuiCheckpointHeader | null;
      previous?: { networkTotalTransactions: number | null } | null;
    }>(QUERY_HEADER, { seq: sequence, prev: Math.max(sequence - 1, 0), hasPrev: sequence > 0 });

    if (!data.checkpoint) {
      throw new Error(`checkpoint ${sequence} not found (not yet produced or pruned)`);
    }

    const total = data.checkpoint.networkTotalTransactions ?? 0;
    const before = sequence > 0 ? data.previous?.networkTotalTransactions : 0;
    if (before === undefined || before === null) {
      throw new Error(`checkpoint ${sequence - 1} not found (pruned)`);
    }

    return this.toBlockData(data.checkpoint, total - before);
  }

  /** Reads every transaction of a checkpoint, page by page, and keeps the programmable ones. */
  private async decodeCheckpoint(sequence: number): Promise<DecodedCheckpoint> {
    const header = await this.readHeader(sequence);
    const all: SuiTransaction[] = [];
    let after: string | null = null;

    do {
      const data: {
        checkpoint: { transactions: { pageInfo: PageInfo; nodes: SuiTransaction[] } | null } | null;
      } = await this.query(QUERY_CHECKPOINT_TRANSACTIONS, { seq: sequence, after });
      const page = data.checkpoint?.transactions;
      if (!page) {
        throw new Error(`checkpoint ${sequence} transactions not found`);
      }
      all.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);

    const transactions: TransactionData[] = [];
    const events: EventData[] = [];

    for (const [index, tx] of all.entries()) {
      if (tx.kind?.__typename !== 'ProgrammableTransaction') {
        continue;
      }
      transactions.push({ ...this.toTransactionData(tx, sequence), transactionIndex: index });
      events.push(...this.toEvents(tx, await this.allEvents(tx), sequence, header.timestamp));
    }

    return { block: header, transactions, events };
  }

  /** The transaction's events, reading further pages when there are more than one page holds. */
  private async allEvents(tx: SuiTransaction): Promise<SuiEvent[]> {
    const events = [...(tx.effects?.events?.nodes ?? [])];
    let pageInfo = tx.effects?.events?.pageInfo;

    while (pageInfo?.hasNextPage && pageInfo.endCursor) {
      const data: {
        transactionEffects: { events: { pageInfo: PageInfo; nodes: SuiEvent[] } | null } | null;
      } = await this.query(QUERY_MORE_EVENTS, { digest: tx.digest, after: pageInfo.endCursor });
      const page = data.transactionEffects?.events;
      if (!page) {
        // Do not acknowledge a checkpoint whose events were only partially fetched.
        throw new Error(`incomplete event page for transaction ${tx.digest}`);
      }
      events.push(...page.nodes);
      pageInfo = page.pageInfo;
    }

    return events;
  }

  private toBlockData(checkpoint: SuiCheckpointHeader, transactionCount: number): BlockData {
    return {
      blockNumber: checkpoint.sequenceNumber,
      blockHash: checkpoint.digest ?? '',
      timestamp: SuiConnector.secondsOf(checkpoint.timestamp),
      transactionCount,
      parentHash: checkpoint.previousCheckpointDigest ?? undefined
    };
  }

  /**
   * `gasUsed` is the gas fee in MIST (computation and storage cost less the storage
   * rebate) and `gasPrice` the price per gas unit in MIST. A programmable transaction has
   * no single recipient, so `toAddress` and `value` come from its balance changes: the
   * first owner other than the sender whose balance grew, and by how much (in that
   * coin's smallest unit). Without one, `toAddress` is empty and `value` is 0.
   */
  private toTransactionData(tx: SuiTransaction, blockNumber: number): TransactionData {
    const sender = tx.sender?.address ?? '';
    const gas = tx.effects?.gasEffects?.gasSummary;
    const recipient = (tx.effects?.balanceChanges?.nodes ?? []).find(
      change =>
        change.owner?.address !== undefined &&
        change.owner.address !== sender &&
        change.amount !== null &&
        BigInt(change.amount) > BigInt(0)
    );
    const status = tx.effects?.status;

    return {
      txHash: tx.digest,
      fromAddress: sender,
      toAddress: recipient?.owner?.address ?? '',
      value: recipient?.amount ?? '0',
      gasUsed: gas ? gas.computationCost + gas.storageCost - gas.storageRebate : undefined,
      gasPrice: tx.gasInput?.gasPrice ?? undefined,
      status: status === 'SUCCESS' ? 'success' : status === 'FAILURE' ? 'failed' : 'pending',
      blockNumber
    };
  }

  private toEvents(tx: SuiTransaction, events: SuiEvent[], blockNumber: number, timestamp: number): EventData[] {
    return events.map(event => {
      const type = event.contents?.type?.repr ?? '';
      const packageAddress = SuiConnector.normalizeAddress(type.split('::')[0]);
      const structName = type.split('<')[0].split('::').pop() ?? type;
      return {
        eventId: `${tx.digest}-${event.sequenceNumber}`,
        contractAddress: packageAddress,
        eventName: structName,
        eventSignature: type,
        blockNumber,
        transactionHash: tx.digest,
        logIndex: event.sequenceNumber,
        timestamp,
        data: (event.contents?.json ?? {}) as Record<string, unknown>,
        topics: [type]
      };
    });
  }

  /** `0x0002` and `0x2` name the same address; compare without leading zeros, lower case. */
  private static normalizeAddress(address: string): string {
    const hex = address.toLowerCase().replace(/^0x/, '').replace(/^0+(?=.)/, '');
    return `0x${hex}`;
  }

  /** GraphQL timestamps are RFC 3339 strings with millisecond precision. */
  private static secondsOf(timestamp: string | null): number {
    return timestamp ? Math.floor(Date.parse(timestamp) / 1000) : 0;
  }

  private lagSeconds(timestamp: string | null): number {
    return Math.floor(Date.now() / 1000) - SuiConnector.secondsOf(timestamp);
  }

  private toChainState(decoded: DecodedCheckpoint, degraded: boolean, maxTransactions?: number): ChainStateData {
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
