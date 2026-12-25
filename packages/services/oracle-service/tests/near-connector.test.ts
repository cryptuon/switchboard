/**
 * NEARConnector against NEAR JSON-RPC responses (no network access).
 */

import { ConnectorFactory } from '../src/connector-factory';
import { NEARConnector } from '../src/connectors/near-connector';
import status from './fixtures/near/status.json';
import block from './fixtures/near/block-187310138.json';
import chunk from './fixtures/near/chunk.json';
import tx from './fixtures/near/tx.json';
import txFailed from './fixtures/near/tx-failed.json';
import txUnknown from './fixtures/near/tx-unknown.json';

const RPC_URL = 'https://rpc.example.org';
const HEIGHT = 187310138;
const HASH = '6RWmTYhXCzjMjoY3Mz1rfFcnBm8E6XeDDbFEPUA4sv1w';
const SIGNER = 'account.rpc-examples.near';
const TRANSFER_TX = 'J3KbUXF9YPu2eGnbDCACxGvmMDZMdP7acGYhVLHGu9y2';

type Handler = (params: unknown) => unknown;
type Routes = Record<string, Handler>;

interface RpcRequest {
  method: string;
  params: unknown;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

/** The fixture block moved to another height, with its own hash and parent. */
function blockAt(height: number, prevHash: string) {
  const copy = clone(block);
  copy.result.header.height = height;
  copy.result.header.hash = `HASH${height}`;
  copy.result.header.prev_hash = prevHash;
  // Shard 0 produced a new chunk; shard 1 carries its older chunk forward.
  copy.result.chunks[0].height_included = height;
  return copy;
}

function mockRpc(routes: Routes): jest.SpyInstance {
  return jest.spyOn(global, 'fetch').mockImplementation(async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as RpcRequest;
    const handler = routes[request.method];
    if (!handler) {
      throw new Error(`unexpected method ${request.method}`);
    }
    const body = handler(request.params);
    if (body === undefined) {
      throw new Error(`unexpected params ${JSON.stringify(request.params)}`);
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
}

function requests(fetchMock: jest.SpyInstance): RpcRequest[] {
  return fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
}

function connector(chainName = 'near'): NEARConnector {
  return new NEARConnector({ rpcUrl: RPC_URL, chainId: 99990001, caip2: ConnectorFactory.getCaip2(chainName)!, networkType: 'near', chainName });
}

const blockRoutes = (byId: Record<string, unknown>, latest: () => unknown): Routes => ({
  status: () => status,
  block: params => {
    const p = params as { finality?: string; block_id?: number | string };
    return p.finality === 'final' ? latest() : byId[String(p.block_id)];
  },
  chunk: params => ((params as { chunk_id: string }).chunk_id ? chunk : undefined)
});

describe('NEARConnector', () => {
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
    it('takes the network from status.chain_id', async () => {
      mockRpc({ status: () => status });
      const near = connector();

      await near.connect();

      expect(near.getNetworkId()).toBe('mainnet');
    });

    it('fails when near-testnet points at a mainnet RPC', async () => {
      mockRpc({ status: () => status });

      await expect(connector('near-testnet').connect()).rejects.toThrow(
        'serves "mainnet", expected "testnet" for near-testnet'
      );
    });

    it('refuses reads before connect', async () => {
      await expect(connector().getLatestBlock()).rejects.toThrow('Not connected to near');
    });
  });

  describe('reads', () => {
    let fetchMock: jest.SpyInstance;
    let near: NEARConnector;

    beforeEach(async () => {
      fetchMock = mockRpc({
        ...blockRoutes({ [HEIGHT]: block, [HASH]: block }, () => block),
        tx: params => {
          const p = params as { tx_hash: string; sender_account_id: string };
          if (p.tx_hash === TRANSFER_TX) return tx;
          if (p.tx_hash === 'FAILED') return txFailed;
          return txUnknown;
        }
      });
      near = connector();
      await near.connect();
    });

    it('parses the latest final block and counts transactions in new chunks only', async () => {
      await expect(near.getLatestBlock()).resolves.toEqual({
        blockNumber: HEIGHT,
        blockHash: HASH,
        parentHash: '9dpVbNH3hnkFnvHkoKzh3yWLSFdbqECHdN7kEtqh9iaa',
        timestamp: 1739254177,
        transactionCount: 2,
        validator: 'kiln.pool.f863973.m0'
      });

      const chunkCalls = requests(fetchMock).filter(r => r.method === 'chunk');
      expect(chunkCalls).toEqual([
        expect.objectContaining({ params: { chunk_id: 'CzPafxtJmM1FnRoasKWAVhceJzZzkz9RKUBQQ4kY9V1v' } })
      ]);
    });

    it('asks for a block by height', async () => {
      const result = await near.getBlockByNumber(HEIGHT);

      expect(result.blockHash).toBe(HASH);
      expect(requests(fetchMock)).toContainEqual(expect.objectContaining({ method: 'block', params: { block_id: HEIGHT } }));
    });

    it('reads a transaction by hash and signer', async () => {
      await expect(near.getTransaction(TRANSFER_TX, SIGNER)).resolves.toEqual({
        txHash: TRANSFER_TX,
        fromAddress: SIGNER,
        toAddress: 'bob.rpc-examples.near',
        value: '1000000000000000000000000',
        gasUsed: 446365125000,
        status: 'success',
        blockNumber: HEIGHT
      });
      expect(requests(fetchMock)).toContainEqual(
        expect.objectContaining({
          method: 'tx',
          params: { tx_hash: TRANSFER_TX, sender_account_id: SIGNER, wait_until: 'NONE' }
        })
      );
    });

    it('reports a failed transaction', async () => {
      await expect(near.getTransaction('FAILED', SIGNER)).resolves.toMatchObject({ status: 'failed' });
    });

    it('needs the signer to look a transaction up', async () => {
      await expect(near.getTransaction(TRANSFER_TX)).rejects.toThrow('needs the sender account id');
    });

    it('passes the RPC error through', async () => {
      await expect(near.getTransaction('MISSING', SIGNER)).rejects.toThrow('UNKNOWN_TRANSACTION');
    });

    it('builds chain state from the chunk transactions', async () => {
      const state = await near.getChainState();

      expect(state.networkHealth).toBe('healthy');
      expect(state.lastSyncedBlock).toBe(HEIGHT);
      expect(state.transactions.map(t => [t.txHash, t.toAddress, t.value, t.status])).toEqual([
        [TRANSFER_TX, 'bob.rpc-examples.near', '1000000000000000000000000', 'pending'],
        ['Ex9UJt5ADqsgSPUnfrGNJQFWkZyG7eANNtDn6D4XAV5z', 'contract.rpc-examples.near', '1', 'pending']
      ]);
    });
  });

  describe('subscriptions', () => {
    // Heights 139 and 141 exist; 140 was skipped, as NEAR heights are not contiguous.
    const b139 = blockAt(HEIGHT + 1, HASH);
    const b141 = blockAt(HEIGHT + 3, 'HASH187310139');
    const byId = { [HASH]: block, HASH187310139: b139, HASH187310141: b141 };

    it('walks back over skipped heights, delivers each block once, and stops after unsubscribe', async () => {
      jest.useFakeTimers();
      let latest: unknown = block;
      const live = mockRpc(blockRoutes(byId, () => latest));
      const near = connector();
      await near.connect();

      const blocks: number[] = [];
      const id = await near.subscribeToBlocks(async b => {
        blocks.push(b.blockNumber);
      });

      latest = b141;
      await jest.advanceTimersByTimeAsync(2000);
      expect(blocks).toEqual([HEIGHT + 1, HEIGHT + 3]);

      await jest.advanceTimersByTimeAsync(2000);
      expect(blocks).toEqual([HEIGHT + 1, HEIGHT + 3]);

      await near.unsubscribe(id);
      const calls = live.mock.calls.length;
      await jest.advanceTimersByTimeAsync(20000);
      expect(live.mock.calls.length).toBe(calls);
      expect(near.getStreamingStatus().activeSubscriptions).toBe(0);
    });

    it('streams chunk transactions as pending and registers event subscriptions without data', async () => {
      jest.useFakeTimers();
      let latest: unknown = block;
      mockRpc(blockRoutes(byId, () => latest));
      const near = connector();
      await near.connect();

      const txs: string[] = [];
      const events: unknown[] = [];
      await near.subscribeToTransactions(async t => {
        txs.push(`${t.blockNumber}:${t.txHash}:${t.status}`);
      });
      await near.subscribeToEvents(async e => {
        events.push(e);
      });

      latest = b139;
      await jest.advanceTimersByTimeAsync(2000);

      expect(txs).toEqual([
        `${HEIGHT + 1}:${TRANSFER_TX}:pending`,
        `${HEIGHT + 1}:Ex9UJt5ADqsgSPUnfrGNJQFWkZyG7eANNtDn6D4XAV5z:pending`
      ]);
      expect(events).toEqual([]);
      expect(near.getStreamingStatus().activeSubscriptions).toBe(2);

      await near.disconnect();
      expect(near.getStreamingStatus().activeSubscriptions).toBe(0);
    });

    it('keeps polling after a failed request', async () => {
      jest.useFakeTimers();
      let latest: unknown = block;
      let fail = false;
      const routes = blockRoutes(byId, () => latest);
      mockRpc({
        ...routes,
        block: params => {
          if (fail) {
            fail = false;
            return { jsonrpc: '2.0', error: { name: 'HANDLER_ERROR', cause: { name: 'NOT_SYNCED_YET' } }, id: 1 };
          }
          return routes.block(params);
        }
      });
      const near = connector();
      await near.connect();
      const blocks: number[] = [];
      await near.subscribeToBlocks(async b => {
        blocks.push(b.blockNumber);
      });

      fail = true;
      await jest.advanceTimersByTimeAsync(2000);
      expect(blocks).toEqual([]);

      latest = b139;
      await jest.advanceTimersByTimeAsync(2000);
      expect(blocks).toEqual([HEIGHT + 1]);

      await near.disconnect();
    });
  });
});
