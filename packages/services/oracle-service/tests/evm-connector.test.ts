import { ethers } from 'ethers';
import type { FakeJsonRpcProvider, FakeWebSocketProvider as FakeWebSocketProviderClass } from './helpers/fake-ethers';
import { blockTimestamp } from './helpers/fake-ethers';

jest.mock('ethers', () => {
  const actual = jest.requireActual('ethers');
  const fakes = jest.requireActual('./helpers/fake-ethers');
  return {
    ...actual,
    ethers: {
      ...actual.ethers,
      JsonRpcProvider: fakes.FakeJsonRpcProvider,
      WebSocketProvider: fakes.FakeWebSocketProvider
    }
  };
});

import { EVMConnector } from '../src/connectors/evm-connector';

// The class the connector actually constructs (from the mocked module)
const FakeWebSocketProvider = ethers.WebSocketProvider as unknown as typeof FakeWebSocketProviderClass;

const flush = () => new Promise(resolve => setImmediate(resolve));

const config = {
  rpcUrl: 'https://eth-mainnet.g.alchemy.com/v2/test-key',
  chainId: 1,
  caip2: 'eip155:1',
  networkType: 'evm' as const,
  chainName: 'ethereum'
};

describe('EVMConnector subscriptions', () => {
  let connector: EVMConnector;

  beforeEach(async () => {
    FakeWebSocketProvider.instances = [];
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    connector = new EVMConnector(config);
    await connector.connect();
  });

  afterEach(async () => {
    await connector.disconnect();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const currentWs = () => FakeWebSocketProvider.instances[FakeWebSocketProvider.instances.length - 1];

  it('stops calling the callback after unsubscribe', async () => {
    const callback = jest.fn(async () => undefined);
    const id = await connector.subscribeToBlocks(callback);

    currentWs().fire('block', 10);
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 10 }));

    await connector.unsubscribe(id);
    expect(currentWs().listenerCount('block')).toBe(0);

    currentWs().fire('block', 11);
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(connector.getStreamingStatus().subscriptionIds).not.toContain(id);
  });

  it('removes the block listener behind a state-change subscription', async () => {
    const callback = jest.fn(async () => undefined);
    const id = await connector.subscribeToStateChanges(callback);
    expect(currentWs().listenerCount('block')).toBe(1);

    await connector.unsubscribe(id);
    expect(currentWs().listenerCount('block')).toBe(0);
    expect(connector.getStreamingStatus().activeSubscriptions).toBe(0);
  });

  it('removes every listener on disconnect even if streaming was never started', async () => {
    await connector.subscribeToBlocks(async () => undefined);
    await connector.subscribeToTransactions(async () => undefined);
    const ws = currentWs();

    await connector.disconnect();
    expect(ws.listenerCount('block')).toBe(0);
    expect(ws.listenerCount('pending')).toBe(0);
    expect(ws.destroyed).toBe(true);
  });

  it('re-attaches live subscriptions to the new provider after the socket closes', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const blocks = jest.fn(async () => undefined);
    const events = jest.fn(async () => undefined);
    const removed = jest.fn(async () => undefined);
    await connector.subscribeToBlocks(blocks);
    await connector.subscribeToEvents(events, ['0x0000000000000000000000000000000000000001']);
    const removedId = await connector.subscribeToBlocks(removed);
    await connector.unsubscribe(removedId);

    const oldWs = currentWs();
    oldWs.websocket.emit('close');

    // Nothing happens before the first backoff delay (1s)
    await jest.advanceTimersByTimeAsync(999);
    expect(FakeWebSocketProvider.instances).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(1);
    await flush();
    expect(FakeWebSocketProvider.instances).toHaveLength(2);
    const newWs = currentWs();
    expect(newWs).not.toBe(oldWs);
    expect(oldWs.destroyed).toBe(true);
    expect(newWs.listenerCount('block')).toBe(1);

    newWs.fire('block', 20);
    newWs.fire({ address: ['0x0000000000000000000000000000000000000001'] }, {
      transactionHash: '0xtx',
      index: 3,
      address: '0x0000000000000000000000000000000000000001',
      blockNumber: 20,
      topics: ['0xtopic'],
      data: '0x'
    });
    await flush();
    await flush();

    expect(blocks).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 20 }));
    expect(events).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
  });

  it('backs off exponentially while reconnects keep failing', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    await connector.subscribeToBlocks(async () => undefined);

    currentWs().websocket.emit('close');
    await jest.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(FakeWebSocketProvider.instances).toHaveLength(2);

    // The new socket closes before it opens: next attempt waits 2s
    currentWs().websocket.emit('close');
    await jest.advanceTimersByTimeAsync(1_999);
    expect(FakeWebSocketProvider.instances).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(1);
    await flush();
    expect(FakeWebSocketProvider.instances).toHaveLength(3);

    // Once a socket opens, the delay starts again at 1s
    currentWs().websocket.emit('open');
    currentWs().websocket.emit('close');
    await jest.advanceTimersByTimeAsync(1_000);
    await flush();
    expect(FakeWebSocketProvider.instances).toHaveLength(4);
  });

  it('does not reconnect after disconnect', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const ws = currentWs();
    await connector.disconnect();
    ws.websocket.emit('close');
    await jest.advanceTimersByTimeAsync(60_000);
    expect(FakeWebSocketProvider.instances).toHaveLength(1);
  });

  it('uses the block timestamp for events and fetches each block once', async () => {
    const address = '0x0000000000000000000000000000000000000001';
    const events: any[] = [];
    await connector.subscribeToEvents(async event => {
      events.push(event);
    }, [address]);

    const log = (index: number) => ({
      transactionHash: '0xtx',
      index,
      address,
      blockNumber: 42,
      topics: ['0xtopic'],
      data: '0xdata'
    });
    currentWs().fire({ address: [address] }, log(0));
    currentWs().fire({ address: [address] }, log(1));
    await flush();
    await flush();

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual(expect.objectContaining({
      eventId: '0xtx_0',
      logIndex: 0,
      blockNumber: 42,
      timestamp: blockTimestamp(42)
    }));
    expect(events[1].eventId).toBe('0xtx_1');
    expect(events[1].timestamp).toBe(blockTimestamp(42));

    const rpc = (connector as any).provider as FakeJsonRpcProvider;
    expect(rpc.getBlockCalls.filter(n => n === 42)).toHaveLength(1);
  });

  it('warns when subscribing to events without contract addresses', async () => {
    await connector.subscribeToEvents(async () => undefined);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('every log on the chain'));
  });
});
