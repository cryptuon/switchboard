import * as fs from 'fs';
import * as path from 'path';
import { SuiConnector } from '../src/connectors/sui-connector';
import { ConnectorFactory } from '../src/connector-factory';
import { BlockData, EventData, TransactionData } from '../src/connectors/base-connector';

const fixture = (name: string): any =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sui', name), 'utf8'));

const ENDPOINT = 'https://graphql.mainnet.sui.io/graphql';
const TESTNET_ID = '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD';
const USER_TX = 'A'.repeat(44);
const FAILED_TX = 'B'.repeat(44);
const SWAP_TX = 'C'.repeat(44);
const PENDING_TX = 'E'.repeat(44);
const UNKNOWN_TX = 'F'.repeat(44);
const ALICE = '0x' + 'a1'.repeat(32);
const BOB = '0x' + 'b0'.repeat(32);
const CAROL = '0x' + 'c4'.repeat(32);
const POOL = '0x' + '9f'.repeat(32);
const DEX_PADDED = '0x' + '0'.repeat(60) + 'de42';
const CHECKPOINT_TIME = 1734567890;

type Route = { status?: number; body: unknown };

/**
 * Names a GraphQL request by what it asks for, so tests can serve fixtures:
 * `chain`, `latest`, `header <seq>`, `transactions <seq> <cursor|start>`,
 * `transaction <digest>` or `events <digest> <cursor>`.
 */
function requestKey(body: { query: string; variables: Record<string, any> }): string {
  const { query, variables } = body;
  if (query.includes('chainIdentifier')) return 'chain';
  if (query.includes('previous: checkpoint')) return `header ${variables.seq}`;
  if (query.includes('transactionEffects(')) return `events ${variables.digest} ${variables.after}`;
  if (query.includes('transaction(digest')) return `transaction ${variables.digest}`;
  if (query.includes('transactions(first')) return `transactions ${variables.seq} ${variables.after ?? 'start'}`;
  return 'latest';
}

/** Serves fixtures by request key; `routes` overrides or adds keys per test. */
function mockService(routes: Record<string, Route> = {}): jest.SpyInstance {
  const defaults: Record<string, Route> = {
    chain: { body: fixture('chain.json') },
    latest: { body: fixture('latest.json') },
    'header 2000': { body: fixture('header-2000.json') },
    'header 0': { body: fixture('header-0.json') },
    'transactions 2000 start': { body: fixture('checkpoint-2000-transactions.json') },
    'transactions 2000 tx-2': { body: fixture('checkpoint-2000-transactions-after-tx-2.json') },
    [`events ${SWAP_TX} ev-1`]: { body: fixture('events-swap-after-ev-1.json') },
    [`transaction ${USER_TX}`]: { body: fixture('transaction-user.json') },
    [`transaction ${PENDING_TX}`]: { body: fixture('transaction-pending.json') },
    [`transaction ${UNKNOWN_TX}`]: { body: fixture('transaction-not-found.json') }
  };
  const table = { ...defaults, ...routes };

  return jest.spyOn(global, 'fetch').mockImplementation(async (_input, init) => {
    const key = requestKey(JSON.parse(String(init?.body)));
    const route = table[key];
    if (!route) {
      return new Response(JSON.stringify({ data: null, errors: [{ message: `no fixture for ${key}` }] }), {
        status: 200
      });
    }
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
  });
}

function requestKeys(spy: jest.SpyInstance): string[] {
  return spy.mock.calls.map(([, init]) => requestKey(JSON.parse(String(init?.body))));
}

function connector(chainName = 'sui', rpcUrl = ENDPOINT, pollIntervalMs?: number): SuiConnector {
  return new SuiConnector(
    { rpcUrl, chainId: 99990004, caip2: ConnectorFactory.getCaip2(chainName)!, networkType: 'move', chainName },
    pollIntervalMs === undefined ? {} : { pollIntervalMs }
  );
}

describe('SuiConnector', () => {
  beforeEach(() => {
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(console, level).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('connect', () => {
    it('checks the chain identifier the service reports', async () => {
      const spy = mockService();
      const sui = connector();
      await sui.connect();
      expect(sui.getChainIdentifier()).toBe('4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S');
      expect(spy.mock.calls[0][0]).toBe(ENDPOINT);
      expect(spy.mock.calls[0][1]?.method).toBe('POST');
    });

    it('rejects a service that serves another chain', async () => {
      mockService({ chain: { body: { data: { ...fixture('chain.json').data, chainIdentifier: TESTNET_ID } } } });
      await expect(connector().connect()).rejects.toThrow(`serves chain ${TESTNET_ID}, expected 4btiui`);
    });

    it('accepts testnet for sui-testnet', async () => {
      mockService({ chain: { body: { data: { ...fixture('chain.json').data, chainIdentifier: TESTNET_ID } } } });
      const sui = connector('sui-testnet', 'https://graphql.testnet.sui.io/graphql');
      await sui.connect();
      expect(sui.getChainIdentifier()).toBe(TESTNET_ID);
    });

    it('adds /graphql when the URL has no path', async () => {
      const spy = mockService();
      await connector('sui', 'https://graphql.mainnet.sui.io/').connect();
      expect(spy.mock.calls[0][0]).toBe(ENDPOINT);
    });

    it('passes on GraphQL errors', async () => {
      mockService({ chain: { body: fixture('error-request-timeout.json') } });
      await expect(connector().connect()).rejects.toThrow('REQUEST_TIMEOUT (Request timed out)');
    });

    it('refuses reads before connect', async () => {
      await expect(connector().getLatestBlock()).rejects.toThrow('Not connected to sui');
    });
  });

  describe('checkpoints as blocks', () => {
    it('reads the latest checkpoint and counts its transactions', async () => {
      const spy = mockService();
      const sui = connector();
      await sui.connect();

      const block = await sui.getLatestBlock();

      expect(block).toEqual<BlockData>({
        blockNumber: 2000,
        blockHash: 'Ckpt2000' + 'x'.repeat(36),
        timestamp: CHECKPOINT_TIME,
        transactionCount: 4,
        parentHash: 'Ckpt1999' + 'x'.repeat(36)
      });
      expect(requestKeys(spy)).toEqual(['chain', 'latest', 'header 2000']);
      const header = JSON.parse(String(spy.mock.calls[2][1]?.body));
      expect(header.variables).toEqual({ seq: 2000, prev: 1999, hasPrev: true });
    });

    it('reads the genesis checkpoint without a previous one', async () => {
      const spy = mockService();
      const sui = connector();
      await sui.connect();

      const block = await sui.getBlockByNumber(0);

      expect(block.blockNumber).toBe(0);
      expect(block.transactionCount).toBe(1);
      expect(block.parentHash).toBeUndefined();
      expect(JSON.parse(String(spy.mock.calls[1][1]?.body)).variables.hasPrev).toBe(false);
    });

    it('reports a checkpoint the service does not have', async () => {
      mockService({ 'header 5': { body: { data: { checkpoint: null, previous: null } } } });
      const sui = connector();
      await sui.connect();
      await expect(sui.getBlockByNumber(5)).rejects.toThrow('checkpoint 5 not found');
    });
  });

  describe('getTransaction', () => {
    it('decodes a SUI transfer with its checkpoint, recipient and gas', async () => {
      mockService();
      const sui = connector();
      await sui.connect();

      expect(await sui.getTransaction(USER_TX)).toEqual<TransactionData>({
        txHash: USER_TX,
        fromAddress: ALICE,
        toAddress: BOB,
        value: '150000000',
        gasUsed: 750000 + 1976000 - 978120,
        gasPrice: '750',
        status: 'success',
        blockNumber: 2000
      });
    });

    it('reports a transaction without a checkpoint as pending', async () => {
      mockService();
      const sui = connector();
      await sui.connect();

      const tx = await sui.getTransaction(PENDING_TX);
      expect(tx.status).toBe('pending');
      expect(tx.blockNumber).toBe(0);
      expect(tx.gasUsed).toBeUndefined();
    });

    it('reports an unknown digest', async () => {
      mockService();
      const sui = connector();
      await sui.connect();
      await expect(sui.getTransaction(UNKNOWN_TX)).rejects.toThrow(`transaction ${UNKNOWN_TX} not found`);
    });
  });

  describe('getChainState', () => {
    it('returns the latest checkpoint with its programmable transactions and all their events', async () => {
      jest.spyOn(Date, 'now').mockReturnValue((CHECKPOINT_TIME + 5) * 1000);
      const spy = mockService();
      const sui = connector();
      await sui.connect();

      const state = await sui.getChainState();

      expect(state.networkHealth).toBe('healthy');
      expect(state.lastSyncedBlock).toBe(2000);
      expect(state.blockData.transactionCount).toBe(4);
      expect(
        state.transactions.map(tx => [tx.txHash, tx.status, tx.toAddress, tx.value, tx.transactionIndex])
      ).toEqual([
        [USER_TX, 'success', BOB, '150000000', 1],
        [FAILED_TX, 'failed', '', '0', 2],
        [SWAP_TX, 'success', POOL, '1000', 3]
      ]);
      expect(state.transactions[2].fromAddress).toBe(CAROL);
      expect(state.events).toHaveLength(2);
      expect(state.events[0]).toEqual<EventData>({
        eventId: `${SWAP_TX}-0`,
        contractAddress: '0xde42',
        eventName: 'SwapEvent',
        eventSignature: `${DEX_PADDED}::pool::SwapEvent`,
        blockNumber: 2000,
        transactionHash: SWAP_TX,
        logIndex: 0,
        timestamp: CHECKPOINT_TIME,
        data: { pool: POOL, amount_in: '1000', amount_out: '2500' },
        topics: [`${DEX_PADDED}::pool::SwapEvent`]
      });
      expect(state.events[1].eventName).toBe('FeeEvent');
      expect(state.events[1].logIndex).toBe(1);
      expect(requestKeys(spy)).toEqual([
        'chain',
        'latest',
        'header 2000',
        'transactions 2000 start',
        'transactions 2000 tx-2',
        `events ${SWAP_TX} ev-1`
      ]);
    });

    it('marks the network degraded when the latest checkpoint is over 30 seconds old', async () => {
      jest.spyOn(Date, 'now').mockReturnValue((CHECKPOINT_TIME + 100) * 1000);
      mockService();
      const sui = connector();
      await sui.connect();
      expect((await sui.getChainState()).networkHealth).toBe('degraded');
    });
  });

  describe('isHealthy', () => {
    it('is true when the latest checkpoint is recent', async () => {
      jest.spyOn(Date, 'now').mockReturnValue((CHECKPOINT_TIME + 5) * 1000);
      mockService();
      expect(await connector().isHealthy()).toBe(true);
    });

    it('is false when the latest checkpoint is over 30 seconds old', async () => {
      jest.spyOn(Date, 'now').mockReturnValue((CHECKPOINT_TIME + 31) * 1000);
      mockService();
      expect(await connector().isHealthy()).toBe(false);
    });

    it('is false when the service fails', async () => {
      mockService({ chain: { status: 503, body: {} } });
      expect(await connector().isHealthy()).toBe(false);
    });
  });

  describe('subscriptions', () => {
    it('retries a checkpoint without delivering partial events when a continuation page is missing', async () => {
      jest.useFakeTimers();
      const latest = fixture('latest.json');
      const initial = mockService({
        latest: { body: { data: { checkpoint: { ...latest.data.checkpoint, sequenceNumber: 1999 } } } }
      });
      const sui = connector('sui', ENDPOINT, 500);
      await sui.connect();
      try {
        const blocks: number[] = [];
        const events: string[] = [];
        await sui.subscribeToBlocks(async block => {
          blocks.push(block.blockNumber);
        });
        await sui.subscribeToEvents(async event => {
          events.push(event.eventName);
        }, [DEX_PADDED]);

        initial.mockRestore();
        const missing = mockService({
          [`events ${SWAP_TX} ev-1`]: { body: { data: { transactionEffects: { events: null } } } }
        });
        await jest.advanceTimersByTimeAsync(500);
        expect(requestKeys(missing)).toContain(`events ${SWAP_TX} ev-1`);
        expect(blocks).toEqual([]);
        expect(events).toEqual([]);

        missing.mockRestore();
        mockService();
        await jest.advanceTimersByTimeAsync(500);
        expect(blocks).toEqual([2000]);
        expect(events).toEqual(['SwapEvent', 'FeeEvent']);

        await jest.advanceTimersByTimeAsync(500);
        expect(blocks).toEqual([2000]);
        expect(events).toEqual(['SwapEvent', 'FeeEvent']);
      } finally {
        await sui.disconnect();
      }
    });

    it('polls new checkpoints and feeds every subscription from one poller', async () => {
      jest.useFakeTimers();
      const latest = fixture('latest.json');
      const spy = mockService({
        latest: { body: { data: { checkpoint: { ...latest.data.checkpoint, sequenceNumber: 1999 } } } }
      });
      const sui = connector('sui', ENDPOINT, 500);
      await sui.connect();

      const blocks: BlockData[] = [];
      const txs: TransactionData[] = [];
      const dexEvents: EventData[] = [];
      await sui.subscribeToBlocks(async block => {
        blocks.push(block);
      });
      await sui.subscribeToTransactions(async tx => {
        txs.push(tx);
      });
      const eventsId = await sui.subscribeToEvents(async event => {
        dexEvents.push(event);
      }, [DEX_PADDED]);

      spy.mockRestore();
      mockService();
      await jest.advanceTimersByTimeAsync(500);

      expect(blocks.map(block => block.blockNumber)).toEqual([2000]);
      expect(txs.map(tx => tx.txHash)).toEqual([USER_TX, FAILED_TX, SWAP_TX]);
      expect(dexEvents.map(event => event.eventName)).toEqual(['SwapEvent', 'FeeEvent']);
      expect(sui.getStreamingStatus().activeSubscriptions).toBe(3);

      await sui.unsubscribe(eventsId);
      expect(sui.getStreamingStatus().activeSubscriptions).toBe(2);

      await sui.disconnect();
      expect(sui.getStreamingStatus().activeSubscriptions).toBe(0);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});

describe('ConnectorFactory routing for Sui', () => {
  it('builds a SuiConnector for sui and sui-testnet', () => {
    expect(ConnectorFactory.createConnector('sui', ENDPOINT)).toBeInstanceOf(SuiConnector);
    expect(ConnectorFactory.createConnector('sui-testnet', 'https://graphql.testnet.sui.io/graphql')).toBeInstanceOf(
      SuiConnector
    );
  });
});

describe('first subscription recovery', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('clears failed subscribe and starts polling after the RPC recovers', async () => {
    jest.useFakeTimers();
    const failed = mockService({ latest: { body: fixture('error-request-timeout.json') } });
    const sui = connector('sui', ENDPOINT, 500);
    const onBlock = jest.fn();
    try {
      await sui.connect();
      await expect(sui.subscribeToBlocks(onBlock)).rejects.toThrow('REQUEST_TIMEOUT');
      const subscriptionsAfterError = sui.getStreamingStatus().activeSubscriptions;

      failed.mockRestore();
      const restored = mockService({
        latest: { body: { data: { checkpoint: { sequenceNumber: 1999, timestamp: new Date().toISOString() } } } }
      });
      const secondOnBlock = jest.fn();
      const ids = await Promise.all([sui.subscribeToBlocks(onBlock), sui.subscribeToBlocks(secondOnBlock)]);
      expect(new Set(ids).size).toBe(2);
      expect(requestKeys(restored).filter(key => key === 'latest')).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(1);
      restored.mockRestore();
      mockService();
      await jest.advanceTimersByTimeAsync(500);

      expect(secondOnBlock).toHaveBeenCalledTimes(1);
      expect({ subscriptionsAfterError, deliveries: onBlock.mock.calls.map(([block]) => block.blockNumber) })
        .toEqual({ subscriptionsAfterError: 0, deliveries: [2000] });
    } finally {
      await sui.disconnect();
    }
  });
});
