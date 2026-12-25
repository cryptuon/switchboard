/**
 * CosmosConnector against recorded-shape CometBFT RPC responses (no network access).
 */

import { ConnectorFactory } from '../src/connector-factory';
import { CosmosConnector } from '../src/connectors/cosmos-connector';
import { BlockData, EventData } from '../src/connectors/base-connector';
import status from './fixtures/cosmos/status.json';
import block from './fixtures/cosmos/block-23000001.json';
import blockResults from './fixtures/cosmos/block_results-23000001.json';
import tx from './fixtures/cosmos/tx.json';
import txNotFound from './fixtures/cosmos/tx-not-found.json';

const RPC_URL = 'https://rpc.example.org';
const TX1 = 'D70952032620CC4E2737EB8AC379806359D8E0B17B0488F627997A0B043ABDED';
const TX2 = '7E814DB5D4915735AAACD7B38BAE9514D42DBB93C7FF98CBE7DCA18788FF3C82';
const CONTRACT = 'cosmos14hj2tavq8fpesdwxxcu44rty3hh90vhujrvcmstl4zr3txmfvw9s4hmalr';

type Routes = Record<string, unknown>;

/** A copy of a fixture with its height (and hash) moved, for polling tests. */
function atHeight<T>(fixture: T, height: number): T {
  const copy = JSON.parse(JSON.stringify(fixture));
  if (copy.result.block) {
    copy.result.block.header.height = String(height);
    copy.result.block_id.hash = `HASH${height}`;
  } else if (copy.result.sync_info) {
    copy.result.sync_info.latest_block_height = String(height);
  } else {
    copy.result.height = String(height);
  }
  return copy;
}

function mockRpc(routes: Routes): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const key = `${url.pathname}${url.search}`;
    const body = routes[key];
    if (body === undefined) {
      throw new Error(`unexpected request ${key}`);
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
}

function connector(chainName = 'cosmos', pollIntervalMs = 6000): CosmosConnector {
  return new CosmosConnector(
    { rpcUrl: RPC_URL, chainId: 99990002, caip2: ConnectorFactory.getCaip2(chainName)!, networkType: 'cosmos', chainName },
    { pollIntervalMs }
  );
}

describe('CosmosConnector', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('connect', () => {
    it('reads the network id from /status', async () => {
      mockRpc({ '/status': status });
      const cosmos = connector();

      await cosmos.connect();

      expect(cosmos.getNetworkId()).toBe('cosmoshub-4');
    });

    it('fails when the node serves a different network', async () => {
      const other = JSON.parse(JSON.stringify(status));
      other.result.node_info.network = 'theta-testnet-001';
      mockRpc({ '/status': other });

      await expect(connector().connect()).rejects.toThrow(
        'serves network "theta-testnet-001", expected "cosmoshub-4"'
      );
    });

    it('takes the expected network from the CAIP-2 id, also for the testnet', async () => {
      const other = JSON.parse(JSON.stringify(status));
      other.result.node_info.network = 'provider';
      mockRpc({ '/status': other });
      const testnet = connector('cosmos-testnet');

      await testnet.connect();
      expect(testnet.getNetworkId()).toBe('provider');

      other.result.node_info.network = 'theta-testnet-001';
      mockRpc({ '/status': other });
      await expect(connector('cosmos-testnet').connect()).rejects.toThrow(
        'serves network "theta-testnet-001", expected "provider"'
      );
    });

    it('refuses reads before connect', async () => {
      await expect(connector().getLatestBlock()).rejects.toThrow('Not connected to cosmos');
    });
  });

  describe('reads', () => {
    let fetchMock: jest.SpyInstance;
    let cosmos: CosmosConnector;

    beforeEach(async () => {
      fetchMock = mockRpc({
        '/status': status,
        '/block': block,
        '/block?height=23000001': block,
        '/block_results?height=23000001': blockResults,
        [`/tx?hash=0x${TX1}`]: tx,
        '/tx?hash=0x7E814DB5D4915735AAACD7B38BAE9514D42DBB93C7FF98CBE7DCA18788FF3C83': txNotFound
      });
      cosmos = connector();
      await cosmos.connect();
    });

    it('parses the latest block', async () => {
      await expect(cosmos.getLatestBlock()).resolves.toEqual<BlockData>({
        blockNumber: 23000001,
        blockHash: '4C1D2A3B5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F80',
        parentHash: '3B0C192A4D5E6F708192A3B4C5D6E7F8091A2B3C4D5E6F708192A3B4C5D6E7F7',
        timestamp: Math.floor(Date.UTC(2024, 10, 5, 10, 20, 30) / 1000),
        transactionCount: 2,
        validator: 'D540AB022088612AC74B287D076DBFBC4A377A2E'
      });
    });

    it('asks for a block by height', async () => {
      const result = await cosmos.getBlockByNumber(23000001);

      expect(result.blockNumber).toBe(23000001);
      expect(fetchMock).toHaveBeenLastCalledWith(
        new URL(`${RPC_URL}/block?height=23000001`),
        expect.anything()
      );
    });

    it('reads a transaction and reports the message transfer, not the fee', async () => {
      await expect(cosmos.getTransaction(`0x${TX1.toLowerCase()}`)).resolves.toEqual({
        txHash: TX1,
        fromAddress: 'cosmos1sender0000000000000000000000000000000',
        toAddress: 'cosmos1recipient00000000000000000000000000000',
        value: '1499999500uatom',
        gasUsed: 85123,
        status: 'success',
        blockNumber: 23000001,
        transactionIndex: 0
      });
    });

    it('passes the node error through', async () => {
      await expect(
        cosmos.getTransaction('7E814DB5D4915735AAACD7B38BAE9514D42DBB93C7FF98CBE7DCA18788FF3C83')
      ).rejects.toThrow('not found');
    });

    it('builds chain state from the latest block and its results', async () => {
      const state = await cosmos.getChainState();

      expect(state.networkHealth).toBe('healthy');
      expect(state.lastSyncedBlock).toBe(23000001);
      expect(state.transactions.map(t => [t.txHash, t.status, t.gasUsed])).toEqual([
        [TX1, 'success', 85123],
        [TX2, 'failed', 30120]
      ]);
      // The failed transaction only paid its fee, so it reports no transfer.
      expect(state.transactions[1]).toMatchObject({ value: '0', toAddress: '' });
      const wasm = state.events.find(e => e.eventName === 'wasm');
      expect(wasm).toMatchObject<Partial<EventData>>({
        contractAddress: CONTRACT,
        transactionHash: TX1,
        blockNumber: 23000001,
        data: expect.objectContaining({ action: 'transfer', amount: '42' })
      });
    });

    it('reports a syncing node as unhealthy', async () => {
      const syncing = JSON.parse(JSON.stringify(status));
      syncing.result.sync_info.catching_up = true;
      fetchMock.mockResolvedValue(new Response(JSON.stringify(syncing)));

      await expect(cosmos.isHealthy()).resolves.toBe(false);
    });
  });

  describe('subscriptions', () => {
    const routes = (latest: number): Routes => ({
      '/status': atHeight(status, latest),
      '/block?height=23000002': atHeight(block, 23000002),
      '/block_results?height=23000002': atHeight(blockResults, 23000002),
      '/block?height=23000003': atHeight(block, 23000003),
      '/block_results?height=23000003': atHeight(blockResults, 23000003)
    });

    it('delivers each new block once and stops after unsubscribe', async () => {
      jest.useFakeTimers();
      const fetchMock = mockRpc(routes(23000001));
      const cosmos = connector();
      await cosmos.connect();

      const blocks: number[] = [];
      const id = await cosmos.subscribeToBlocks(async b => {
        blocks.push(b.blockNumber);
      });
      expect(cosmos.getStreamingStatus().subscriptionIds).toEqual([id]);

      fetchMock.mockRestore();
      const next = mockRpc(routes(23000003));
      await jest.advanceTimersByTimeAsync(6000);
      expect(blocks).toEqual([23000002, 23000003]);

      await jest.advanceTimersByTimeAsync(6000);
      expect(blocks).toEqual([23000002, 23000003]);

      await cosmos.unsubscribe(id);
      const callsAfterUnsubscribe = next.mock.calls.length;
      await jest.advanceTimersByTimeAsync(30000);
      expect(next.mock.calls.length).toBe(callsAfterUnsubscribe);
      expect(cosmos.getStreamingStatus().activeSubscriptions).toBe(0);
    });

    it('filters events by contract address and streams transactions', async () => {
      jest.useFakeTimers();
      mockRpc(routes(23000001));
      const cosmos = connector();
      await cosmos.connect();

      const events: EventData[] = [];
      const txs: string[] = [];
      await cosmos.subscribeToEvents(async e => {
        events.push(e);
      }, [CONTRACT]);
      await cosmos.subscribeToTransactions(async t => {
        txs.push(`${t.blockNumber}:${t.status}`);
      });

      jest.restoreAllMocks();
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      mockRpc(routes(23000002));
      await jest.advanceTimersByTimeAsync(6000);

      expect(events.map(e => [e.eventName, e.contractAddress, e.blockNumber])).toEqual([
        ['wasm', CONTRACT, 23000002]
      ]);
      expect(txs).toEqual(['23000002:success', '23000002:failed']);

      await cosmos.disconnect();
      expect(cosmos.getStreamingStatus().activeSubscriptions).toBe(0);
    });

    it('keeps polling after a failed request', async () => {
      jest.useFakeTimers();
      mockRpc(routes(23000001));
      const cosmos = connector();
      await cosmos.connect();
      const blocks: number[] = [];
      await cosmos.subscribeToBlocks(async b => {
        blocks.push(b.blockNumber);
      });

      jest.restoreAllMocks();
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNRESET'));
      await jest.advanceTimersByTimeAsync(6000);
      expect(blocks).toEqual([]);

      mockRpc(routes(23000002));
      await jest.advanceTimersByTimeAsync(6000);
      expect(blocks).toEqual([23000002]);

      await cosmos.disconnect();
    });
  });
});
