import { EventEmitter } from 'events';

// Fakes for the ethers providers used by EVMConnector. The WebSocket provider
// is backed by an EventEmitter, so tests can emit 'block' and log events and
// close the socket without any network.

export const blockTimestamp = (blockNumber: number) => 1_700_000_000 + blockNumber;

type Listener = (...args: any[]) => void;

export class FakeSocket extends EventEmitter {}

export class FakeWebSocketProvider {
  static instances: FakeWebSocketProvider[] = [];
  readonly websocket = new FakeSocket();
  destroyed = false;
  private readonly emitter = new EventEmitter();

  constructor(readonly url: string) {
    FakeWebSocketProvider.instances.push(this);
  }

  private static key(event: unknown): string {
    return typeof event === 'string' ? event : JSON.stringify(event);
  }

  // ethers v6 returns a Promise from on/off
  async on(event: unknown, listener: Listener): Promise<this> {
    this.emitter.on(FakeWebSocketProvider.key(event), listener);
    return this;
  }

  async off(event: unknown, listener: Listener): Promise<this> {
    this.emitter.off(FakeWebSocketProvider.key(event), listener);
    return this;
  }

  fire(event: unknown, ...args: unknown[]): boolean {
    return this.emitter.emit(FakeWebSocketProvider.key(event), ...args);
  }

  listenerCount(event: unknown): number {
    return this.emitter.listenerCount(FakeWebSocketProvider.key(event));
  }

  async destroy(): Promise<void> {
    this.destroyed = true;
  }
}

export class FakeJsonRpcProvider {
  getBlockCalls: number[] = [];

  constructor(readonly url: string) {}

  async getNetwork() {
    return { chainId: BigInt(1) };
  }

  async getBlock(blockNumber: number) {
    this.getBlockCalls.push(blockNumber);
    return {
      number: blockNumber,
      hash: `0xhash${blockNumber}`,
      timestamp: blockTimestamp(blockNumber),
      transactions: [],
      parentHash: `0xparent${blockNumber}`,
      miner: '0xminer'
    };
  }

  destroy(): void {}
}
