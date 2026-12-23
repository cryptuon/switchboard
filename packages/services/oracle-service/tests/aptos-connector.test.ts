import * as fs from 'fs';
import * as path from 'path';
import { AptosConnector } from '../src/connectors/aptos-connector';
import { ConnectorFactory } from '../src/connector-factory';
import { SuiConnector } from '../src/connectors/sui-connector';
import { BlockData, EventData, TransactionData } from '../src/connectors/base-connector';

const fixture = (name: string): any =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'aptos', name), 'utf8'));

const NODE = 'https://fullnode.mainnet.aptoslabs.com/v1';
const USER_TX = '0x' + 'a'.repeat(64);
const PENDING_TX = '0x' + '3'.repeat(64);
const UNKNOWN_TX = '0x' + '4'.repeat(64);
const ALICE = '0x' + 'a1'.repeat(32);
const BOB = '0x' + 'b0'.repeat(32);
const CAROL = '0x' + 'c4'.repeat(32);
const DEX = '0x' + 'de'.repeat(32);
const PROPOSER = '0x' + '7a'.repeat(32);

type Route = { status?: number; body: unknown };

/** Serves fixtures by request path; `routes` overrides or adds paths per test. */
function mockNode(routes: Record<string, Route> = {}): jest.SpyInstance {
  const defaults: Record<string, Route> = {
    '/v1': { body: fixture('ledger-info.json') },
    '/v1/blocks/by_height/1000?with_transactions=true': { body: fixture('block-1000.json') },
    '/v1/transactions?start=5003&limit=2': { body: fixture('transactions-5003-2.json') },
    '/v1/blocks/by_version/5001': { body: fixture('block-1000-header.json') },
    [`/v1/transactions/by_hash/${USER_TX}`]: { body: fixture('transaction-user.json') },
    [`/v1/transactions/by_hash/${PENDING_TX}`]: { body: fixture('transaction-pending.json') },
    [`/v1/transactions/by_hash/${UNKNOWN_TX}`]: { status: 404, body: fixture('error-transaction-not-found.json') },
    '/v1/-/healthy?duration_secs=30': { body: { message: 'aptos-node:ok' } }
  };
  const table = { ...defaults, ...routes };

  return jest.spyOn(global, 'fetch').mockImplementation(async input => {
    const url = new URL(String(input));
    const key = url.pathname.replace(/\/$/, '') + url.search;
    const route = table[key];
    if (!route) {
      return new Response(JSON.stringify({ message: `no fixture for ${key}`, error_code: 'web_framework_error' }), {
        status: 404
      });
    }
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
  });
}

function requestedPaths(spy: jest.SpyInstance): string[] {
  return spy.mock.calls.map(([input]) => {
    const url = new URL(String(input));
    return url.pathname + url.search;
  });
}

function connector(chainName = 'aptos', rpcUrl = NODE, pollIntervalMs?: number): AptosConnector {
  return new AptosConnector(
    { rpcUrl, chainId: 99990005, caip2: ConnectorFactory.getCaip2(chainName)!, networkType: 'move', chainName },
    pollIntervalMs === undefined ? {} : { pollIntervalMs }
  );
}

describe('AptosConnector', () => {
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
    it('checks the chain id the node reports', async () => {
      mockNode();
      const aptos = connector();
      await aptos.connect();
      expect(aptos.getNetworkChainId()).toBe(1);
    });

    it('rejects a node that serves another chain', async () => {
      mockNode({ '/v1': { body: { ...fixture('ledger-info.json'), chain_id: 2 } } });
      await expect(connector().connect()).rejects.toThrow('serves chain id 2, expected 1 for aptos');
    });

    it('accepts testnet for aptos-testnet', async () => {
      mockNode({ '/v1': { body: { ...fixture('ledger-info.json'), chain_id: 2 } } });
      const aptos = connector('aptos-testnet', 'https://fullnode.testnet.aptoslabs.com/v1');
      await aptos.connect();
      expect(aptos.getNetworkChainId()).toBe(2);
    });

    it('adds /v1 when the URL leaves it out', async () => {
      const spy = mockNode();
      await connector('aptos', 'https://fullnode.mainnet.aptoslabs.com/').connect();
      expect(String(spy.mock.calls[0][0])).toBe('https://fullnode.mainnet.aptoslabs.com/v1/');
    });

    it('refuses reads before connect', async () => {
      await expect(connector().getLatestBlock()).rejects.toThrow('Not connected to aptos');
    });
  });

  describe('blocks', () => {
    it('reads the latest block, including transactions past the inline page', async () => {
      const spy = mockNode();
      const aptos = connector();
      await aptos.connect();

      const block = await aptos.getLatestBlock();

      expect(block).toEqual<BlockData>({
        blockNumber: 1000,
        blockHash: '0x' + 'f'.repeat(64),
        timestamp: 1734567890,
        transactionCount: 3,
        validator: PROPOSER
      });
      expect(requestedPaths(spy)).toContain('/v1/transactions?start=5003&limit=2');
    });

    it('reads a block by height', async () => {
      mockNode();
      const aptos = connector();
      await aptos.connect();
      expect((await aptos.getBlockByNumber(1000)).blockNumber).toBe(1000);
    });

    it('reports the node error for a missing block', async () => {
      mockNode({
        '/v1/blocks/by_height/5?with_transactions=true': {
          status: 410,
          body: { message: 'Block has been pruned', error_code: 'block_pruned' }
        }
      });
      const aptos = connector();
      await aptos.connect();
      await expect(aptos.getBlockByNumber(5)).rejects.toThrow('block_pruned (Block has been pruned)');
    });
  });

  describe('getTransaction', () => {
    it('decodes a committed transfer with its block and position', async () => {
      mockNode();
      const aptos = connector();
      await aptos.connect();

      expect(await aptos.getTransaction(USER_TX)).toEqual<TransactionData>({
        txHash: USER_TX,
        fromAddress: ALICE,
        toAddress: BOB,
        value: '150000000',
        gasUsed: 12,
        gasPrice: '100',
        status: 'success',
        blockNumber: 1000,
        transactionIndex: 1
      });
    });

    it('reports a mempool transaction as pending', async () => {
      mockNode();
      const aptos = connector();
      await aptos.connect();

      const tx = await aptos.getTransaction(PENDING_TX);
      expect(tx.status).toBe('pending');
      expect(tx.toAddress).toBe(BOB);
      expect(tx.value).toBe('42');
      expect(tx.blockNumber).toBe(0);
    });

    it('passes on transaction_not_found', async () => {
      mockNode();
      const aptos = connector();
      await aptos.connect();
      await expect(aptos.getTransaction(UNKNOWN_TX)).rejects.toThrow('transaction_not_found');
    });
  });

  describe('getChainState', () => {
    it('returns the latest block with its user transactions and their events', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(1734567895_000);
      mockNode();
      const aptos = connector();
      await aptos.connect();

      const state = await aptos.getChainState();

      expect(state.networkHealth).toBe('healthy');
      expect(state.lastSyncedBlock).toBe(1000);
      expect(state.transactions.map(tx => [tx.txHash, tx.status, tx.toAddress, tx.value])).toEqual([
        [USER_TX, 'success', BOB, '150000000'],
        ['0x' + 'b'.repeat(64), 'failed', DEX, '0'],
        ['0x' + 'c'.repeat(64), 'success', CAROL, '2500']
      ]);
      expect(state.events).toHaveLength(5);
      expect(state.events[0]).toEqual<EventData>({
        eventId: `${USER_TX}-0`,
        contractAddress: '0x1',
        eventName: 'Withdraw',
        eventSignature: '0x1::fungible_asset::Withdraw',
        blockNumber: 1000,
        transactionHash: USER_TX,
        logIndex: 0,
        timestamp: 1734567890,
        data: { amount: '150000000', store: '0x' + '5a'.repeat(32) },
        topics: ['0x1::fungible_asset::Withdraw']
      });
      expect(state.events[4].eventName).toBe('SwapEvent');
      expect(state.events[4].contractAddress).toBe(DEX);
    });

    it('marks the network degraded when the ledger is over 30 seconds old', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(1734567990_000);
      mockNode();
      const aptos = connector();
      await aptos.connect();
      expect((await aptos.getChainState()).networkHealth).toBe('degraded');
    });
  });

  describe('isHealthy', () => {
    it('uses the node readiness check', async () => {
      const spy = mockNode();
      expect(await connector().isHealthy()).toBe(true);
      expect(requestedPaths(spy)).toContain('/v1/-/healthy?duration_secs=30');
    });

    it('is false when the node is behind', async () => {
      mockNode({
        '/v1/-/healthy?duration_secs=30': {
          status: 503,
          body: { message: 'The latest ledger info timestamp is too old', error_code: 'health_check_failed' }
        }
      });
      expect(await connector().isHealthy()).toBe(false);
    });
  });

  describe('subscriptions', () => {
    it('polls new heights and feeds every subscription from one poller', async () => {
      jest.useFakeTimers();
      const ledger = fixture('ledger-info.json');
      const spy = mockNode({ '/v1': { body: { ...ledger, block_height: '999' } } });
      const aptos = connector('aptos', NODE, 500);
      await aptos.connect();

      const blocks: BlockData[] = [];
      const txs: TransactionData[] = [];
      const coinEvents: EventData[] = [];
      await aptos.subscribeToBlocks(async block => {
        blocks.push(block);
      });
      await aptos.subscribeToTransactions(async tx => {
        txs.push(tx);
      });
      const eventsId = await aptos.subscribeToEvents(async event => {
        coinEvents.push(event);
      }, ['0x0000000000000000000000000000000000000000000000000000000000000001']);

      spy.mockRestore();
      mockNode();
      await jest.advanceTimersByTimeAsync(500);

      expect(blocks.map(block => block.blockNumber)).toEqual([1000]);
      expect(txs).toHaveLength(3);
      expect(coinEvents.map(event => event.eventName)).toEqual(['Withdraw', 'Deposit', 'FeeStatement', 'FeeStatement']);
      expect(aptos.getStreamingStatus().activeSubscriptions).toBe(3);

      await aptos.unsubscribe(eventsId);
      expect(aptos.getStreamingStatus().activeSubscriptions).toBe(2);

      await aptos.disconnect();
      expect(aptos.getStreamingStatus().activeSubscriptions).toBe(0);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});

describe('ConnectorFactory routing for Move chains', () => {
  it('builds an AptosConnector for aptos and a SuiConnector for sui', () => {
    const aptos = ConnectorFactory.createConnector('aptos', NODE);
    const sui = ConnectorFactory.createConnector('sui', 'https://graphql.mainnet.sui.io/graphql');
    expect(aptos).toBeInstanceOf(AptosConnector);
    expect(sui).toBeInstanceOf(SuiConnector);
  });
});
