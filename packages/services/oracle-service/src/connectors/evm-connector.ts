/**
 * EVM-Compatible Chain Connector with Real-time Streaming
 *
 * Generic connector that works with all EVM-compatible chains
 * (Ethereum, Polygon, Arbitrum, Optimism, BSC, Avalanche, etc.)
 *
 * Features real-time WebSocket subscriptions for sub-400ms latency
 */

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
import { ethers } from 'ethers';

type ProviderListener = (...args: any[]) => void;

interface LiveSubscription {
  event: ethers.ProviderEvent;
  listener: ProviderListener;
}

const RECONNECT_BASE_DELAY_MS = 1_000;
const RECONNECT_MAX_DELAY_MS = 30_000;
const BLOCK_TIMESTAMP_CACHE_SIZE = 256;

export class EVMConnector extends BaseConnector {
  private provider: ethers.JsonRpcProvider | null = null;
  private wsProvider: ethers.WebSocketProvider | null = null;
  private isConnected = false;
  // ethers listener for each subscription id, so `unsubscribe` can call
  // `off` and a reconnect can re-attach it to the new provider.
  private liveSubscriptions = new Map<string, LiveSubscription>();
  // A state-change subscription is backed by a block subscription.
  private stateChangeBlockSubscriptions = new Map<string, string>();
  private blockTimestamps = new Map<number, Promise<number>>();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isDisconnecting = false;

  constructor(config: ChainConnectorConfig) {
    super(config);
    this.validateConfig();
  }

  async connect(): Promise<void> {
    try {
      console.log(`[${this.config.chainName}] Connecting to EVM network...`);
      this.isDisconnecting = false;

      // Create HTTP provider for standard RPC calls
      this.provider = new ethers.JsonRpcProvider(this.config.rpcUrl);

      // Create WebSocket provider for real-time subscriptions
      const wsUrl = this.convertToWebSocketUrl(this.config.rpcUrl);
      if (wsUrl) {
        this.wsProvider = this.createWebSocketProvider(wsUrl);
      }

      // Test connection
      const network = await this.provider.getNetwork();
      if (Number(network.chainId) !== this.config.chainId) {
        throw new Error(`Chain ID mismatch: expected ${this.config.chainId}, got ${network.chainId}`);
      }

      this.isConnected = true;
      console.log(`[${this.config.chainName}] ✅ Connected successfully (Chain ID: ${network.chainId})`);

      if (this.wsProvider) {
        console.log(`[${this.config.chainName}] ✅ WebSocket streaming enabled`);
      }
    } catch (error: any) {
      this.handleError(error, 'connect');
    }
  }

  async disconnect(): Promise<void> {
    this.isDisconnecting = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    // Stop all streaming subscriptions
    await this.stopStreaming();

    // stopStreaming() does nothing unless startStreaming() was called, so
    // remove any listeners that are still attached.
    for (const subscriptionId of Array.from(this.stateChangeBlockSubscriptions.keys())) {
      await this.unsubscribe(subscriptionId);
    }
    for (const subscriptionId of Array.from(this.liveSubscriptions.keys())) {
      await this.unsubscribe(subscriptionId);
    }

    // Close WebSocket connection
    if (this.wsProvider) {
      await this.wsProvider.destroy();
      this.wsProvider = null;
    }

    // Close HTTP provider
    if (this.provider) {
      this.provider.destroy();
      this.provider = null;
    }

    this.isConnected = false;
    console.log(`[${this.config.chainName}] 🔌 Disconnected`);
  }

  async getLatestBlock(): Promise<BlockData> {
    this.ensureConnected();

    try {
      const block = await this.provider!.getBlock('latest');
      if (!block) {
        throw new Error('Latest block not found');
      }

      return {
        blockNumber: block.number,
        blockHash: block.hash!,
        timestamp: block.timestamp,
        transactionCount: block.transactions.length,
        parentHash: block.parentHash,
        validator: block.miner || 'unknown'
      };
    } catch (error: any) {
      this.handleError(error, 'getLatestBlock');
    }
  }

  async getBlockByNumber(blockNumber: number): Promise<BlockData> {
    this.ensureConnected();

    try {
      const block = await this.provider!.getBlock(blockNumber);
      if (!block) {
        throw new Error(`Block ${blockNumber} not found`);
      }

      return {
        blockNumber: block.number,
        blockHash: block.hash!,
        timestamp: block.timestamp,
        transactionCount: block.transactions.length,
        parentHash: block.parentHash,
        validator: block.miner || 'unknown'
      };
    } catch (error: any) {
      this.handleError(error, 'getBlockByNumber');
    }
  }

  async getTransaction(txHash: string): Promise<TransactionData> {
    this.ensureConnected();

    try {
      const [tx, receipt] = await Promise.all([
        this.provider!.getTransaction(txHash),
        this.provider!.getTransactionReceipt(txHash)
      ]);

      if (!tx) {
        throw new Error(`Transaction ${txHash} not found`);
      }

      return {
        txHash: tx.hash,
        fromAddress: tx.from!,
        toAddress: tx.to || '0x0000000000000000000000000000000000000000',
        value: ethers.formatEther(tx.value),
        gasUsed: receipt?.gasUsed ? Number(receipt.gasUsed) : undefined,
        gasPrice: tx.gasPrice ? ethers.formatUnits(tx.gasPrice, 'gwei') : undefined,
        status: receipt ? (receipt.status === 1 ? 'success' : 'failed') : 'pending',
        blockNumber: tx.blockNumber || 0,
        transactionIndex: tx.index
      };
    } catch (error: any) {
      this.handleError(error, 'getTransaction');
    }
  }

  async getChainState(): Promise<ChainStateData> {
    this.ensureConnected();

    try {
      const latestBlock = await this.getLatestBlock();

      return {
        chainId: this.config.chainId,
        caip2: this.config.caip2,
        chainName: this.config.chainName,
        blockData: latestBlock,
        transactions: [], // Will be populated by streaming
        events: [], // Will be populated by streaming
        networkHealth: 'healthy',
        lastSyncedBlock: latestBlock.blockNumber
      };
    } catch (error: any) {
      this.handleError(error, 'getChainState');
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      if (!this.isConnected) {
        await this.connect();
      }

      // Try to fetch latest block as a health check
      await this.getLatestBlock();
      return true;
    } catch (error: any) {
      console.warn(`[${this.config.chainName}] Health check failed:`, String(error));
      return false;
    }
  }

  // Real-time streaming implementations
  async subscribeToBlocks(callback: BlockStreamCallback): Promise<string> {
    if (!this.wsProvider) {
      throw new Error(`WebSocket not available for ${this.config.chainName}. Real-time streaming disabled.`);
    }

    const __subscriptionId = `block_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    try {
      await this.attachListener(__subscriptionId, 'block', async (blockNumber: number) => {
        try {
          const blockData = await this.getBlockByNumber(blockNumber);
          await callback(blockData);
        } catch (error: any) {
          console.error(`[${this.config.chainName}] Error processing block ${blockNumber}:`, error);
        }
      });

      this.addSubscription(__subscriptionId);

      console.log(`[${this.config.chainName}] ✅ Subscribed to real-time blocks (${__subscriptionId})`);
      return __subscriptionId;
    } catch (error: any) {
      this.handleError(error, 'subscribeToBlocks');
    }
  }

  async subscribeToTransactions(callback: TransactionStreamCallback): Promise<string> {
    if (!this.wsProvider) {
      throw new Error(`WebSocket not available for ${this.config.chainName}. Real-time streaming disabled.`);
    }

    const __subscriptionId = `tx_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    try {
      // Subscribe to pending transactions
      await this.attachListener(__subscriptionId, 'pending', async (txHash: string) => {
        try {
          const txData = await this.getTransaction(txHash);
          await callback(txData);
        } catch (error: any) {
          // Ignore errors for pending transactions as they might not be available yet
        }
      });

      this.addSubscription(__subscriptionId);

      console.log(`[${this.config.chainName}] ✅ Subscribed to real-time transactions (${__subscriptionId})`);
      return __subscriptionId;
    } catch (error: any) {
      this.handleError(error, 'subscribeToTransactions');
    }
  }

  async subscribeToEvents(callback: EventStreamCallback, __contractAddresses?: string[]): Promise<string> {
    if (!this.wsProvider) {
      throw new Error(`WebSocket not available for ${this.config.chainName}. Real-time streaming disabled.`);
    }

    const __subscriptionId = `event_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    try {
      // Create filter for events
      const filter: ethers.EventFilter = __contractAddresses?.length
        ? { address: __contractAddresses }
        : {}; // Listen to all events if no specific contracts

      if (!__contractAddresses?.length) {
        console.warn(
          `[${this.config.chainName}] subscribeToEvents without contract addresses receives every log on the chain; ` +
          'pass contractAddresses to limit RPC traffic.'
        );
      }

      await this.attachListener(__subscriptionId, filter, async (log: ethers.Log) => {
        try {
          const eventData: EventData = {
            eventId: `${log.transactionHash}_${log.index}`,
            contractAddress: log.address,
            eventName: 'Unknown', // Would need ABI to decode
            eventSignature: log.topics[0] || '',
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            logIndex: log.index,
            // Block time in seconds, the same unit as BlockData.timestamp
            timestamp: await this.getBlockTimestamp(log.blockNumber),
            data: log.data ? { raw: log.data } : {},
            topics: [...(log.topics || [])]
          };

          await callback(eventData);
        } catch (error: any) {
          console.error(`[${this.config.chainName}] Error processing event:`, error);
        }
      });

      this.addSubscription(__subscriptionId);

      console.log(`[${this.config.chainName}] ✅ Subscribed to real-time events (${__subscriptionId})`);
      return __subscriptionId;
    } catch (error: any) {
      this.handleError(error, 'subscribeToEvents');
    }
  }

  async subscribeToStateChanges(callback: StateChangeCallback): Promise<string> {
    const __subscriptionId = `state_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    try {
      // Subscribe to blocks and aggregate state changes
      const blockSubscriptionId = await this.subscribeToBlocks(async (blockData) => {
        try {
          const stateChange: ChainStateData = {
            chainId: this.config.chainId,
            caip2: this.config.caip2,
            chainName: this.config.chainName,
            blockData,
            transactions: [], // Would be populated by block's transactions
            events: [], // Would be populated by block's events
            networkHealth: 'healthy',
            lastSyncedBlock: blockData.blockNumber
          };

          await callback(stateChange);
        } catch (error: any) {
          console.error(`[${this.config.chainName}] Error processing state change:`, error);
        }
      });

      this.stateChangeBlockSubscriptions.set(__subscriptionId, blockSubscriptionId);
      this.addSubscription(__subscriptionId);

      console.log(`[${this.config.chainName}] ✅ Subscribed to real-time state changes (${__subscriptionId})`);
      return __subscriptionId;
    } catch (error: any) {
      this.handleError(error, 'subscribeToStateChanges');
    }
  }

  async unsubscribe(___subscriptionId: string): Promise<void> {
    try {
      // A state-change subscription owns a block subscription
      const blockSubscriptionId = this.stateChangeBlockSubscriptions.get(___subscriptionId);
      if (blockSubscriptionId) {
        this.stateChangeBlockSubscriptions.delete(___subscriptionId);
        await this.unsubscribe(blockSubscriptionId);
      }

      // Drop it from the map first so a reconnect cannot re-attach it
      const live = this.liveSubscriptions.get(___subscriptionId);
      if (live) {
        this.liveSubscriptions.delete(___subscriptionId);
        if (this.wsProvider) {
          await this.wsProvider.off(live.event, live.listener);
        }
      }

      this.removeSubscription(___subscriptionId);

      console.log(`[${this.config.chainName}] ✅ Unsubscribed (${___subscriptionId})`);
    } catch (error: any) {
      console.warn(`[${this.config.chainName}] Failed to unsubscribe ${___subscriptionId}:`, error);
    }
  }

  // WebSocket utility methods
  private convertToWebSocketUrl(httpUrl: string): string | null {
    try {
      if (httpUrl.includes('wss://')) {
        return httpUrl;
      }

      // Convert common HTTP RPC URLs to WebSocket
      if (httpUrl.includes('infura.io')) {
        return httpUrl.replace('https://', 'wss://').replace('/v3/', '/ws/v3/');
      }
      if (httpUrl.includes('alchemy.com')) {
        return httpUrl.replace('https://', 'wss://').replace('/v2/', '/v2/');
      }
      if (httpUrl.includes('quicknode.com')) {
        return httpUrl.replace('https://', 'wss://');
      }

      console.warn(`[${this.config.chainName}] Could not convert ${httpUrl} to WebSocket URL. Streaming disabled.`);
      return null;
    } catch (error: any) {
      console.warn(`[${this.config.chainName}] WebSocket URL conversion failed:`, error);
      return null;
    }
  }

  private createWebSocketProvider(wsUrl: string): ethers.WebSocketProvider {
    const provider = new ethers.WebSocketProvider(wsUrl);

    // Set up WebSocket error handling
    const ws = provider.websocket as any;
    ws.on('open', () => {
      if (provider === this.wsProvider) {
        this.reconnectAttempts = 0;
      }
    });

    ws.on('error', (error: any) => {
      console.error(`[${this.config.chainName}] WebSocket error:`, error);
    });

    ws.on('close', () => {
      // Ignore sockets that were replaced or closed by disconnect()
      if (provider !== this.wsProvider || this.isDisconnecting) {
        return;
      }
      console.warn(`[${this.config.chainName}] WebSocket connection closed, attempting reconnect...`);
      this.scheduleReconnect();
    });

    return provider;
  }

  private async attachListener(
    subscriptionId: string,
    event: ethers.ProviderEvent,
    listener: ProviderListener
  ): Promise<void> {
    await this.wsProvider!.on(event, listener);
    this.liveSubscriptions.set(subscriptionId, { event, listener });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.isDisconnecting) {
      return;
    }

    // Bounded exponential backoff: 1s, 2s, 4s, ... up to 30s
    const delay = Math.min(RECONNECT_BASE_DELAY_MS * 2 ** this.reconnectAttempts, RECONNECT_MAX_DELAY_MS);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnectWebSocket();
    }, delay);
  }

  private async reconnectWebSocket(): Promise<void> {
    const wsUrl = this.convertToWebSocketUrl(this.config.rpcUrl);
    if (!wsUrl || this.isDisconnecting) {
      return;
    }

    console.log(`[${this.config.chainName}] Attempting WebSocket reconnection (attempt ${this.reconnectAttempts})...`);

    const oldProvider = this.wsProvider;
    try {
      const newProvider = this.createWebSocketProvider(wsUrl);
      this.wsProvider = newProvider;

      // Re-attach every live subscription to the new provider
      for (const { event, listener } of this.liveSubscriptions.values()) {
        await newProvider.on(event, listener);
      }

      console.log(
        `[${this.config.chainName}] ✅ WebSocket reconnected, ${this.liveSubscriptions.size} subscription(s) restored`
      );
    } catch (error: any) {
      console.error(`[${this.config.chainName}] WebSocket reconnection failed:`, error);
      this.scheduleReconnect();
    }

    if (oldProvider && oldProvider !== this.wsProvider) {
      try {
        await oldProvider.destroy();
      } catch (error: any) {
        console.warn(`[${this.config.chainName}] Failed to destroy old WebSocket provider:`, error);
      }
    }
  }

  private getBlockTimestamp(blockNumber: number): Promise<number> {
    let timestamp = this.blockTimestamps.get(blockNumber);
    if (!timestamp) {
      timestamp = this.getBlockByNumber(blockNumber).then(block => block.timestamp);
      // Forget failed lookups so the next event for this block retries
      timestamp.catch(() => this.blockTimestamps.delete(blockNumber));
      this.blockTimestamps.set(blockNumber, timestamp);

      if (this.blockTimestamps.size > BLOCK_TIMESTAMP_CACHE_SIZE) {
        const oldest = this.blockTimestamps.keys().next().value;
        if (oldest !== undefined) {
          this.blockTimestamps.delete(oldest);
        }
      }
    }
    return timestamp;
  }

  // Helper methods
  private ensureConnected(): void {
    if (!this.isConnected) {
      throw new Error(`Not connected to ${this.config.chainName}`);
    }
  }

  private generateMockHash(): string {
    return Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }

  private getNetworkSpecificValidator(): string {
    // Different networks have different validator/miner formats
    switch (this.config.chainName.toLowerCase()) {
      case 'ethereum':
        return `0x${this.generateMockHash().substring(0, 40)}`; // Miner address
      case 'polygon':
        return `0x${this.generateMockHash().substring(0, 40)}`; // Validator address
      case 'bsc':
        return `0x${this.generateMockHash().substring(0, 40)}`; // Validator address
      default:
        return `0x${this.generateMockHash().substring(0, 40)}`;
    }
  }

  private getNetworkSpecificGasPrice(): string {
    // Different networks have different typical gas prices
    const gasMultiplier = this.getGasPriceMultiplier();
    const baseGasPrice = Math.random() * 50 * gasMultiplier;
    return baseGasPrice.toFixed(9);
  }

  private getGasPriceMultiplier(): number {
    switch (this.config.chainName.toLowerCase()) {
      case 'ethereum': return 20; // Higher gas prices
      case 'polygon': return 0.1; // Very low gas prices
      case 'arbitrum': return 1; // Low gas prices
      case 'optimism': return 1; // Low gas prices
      case 'bsc': return 0.2; // Low gas prices
      case 'avalanche': return 0.5; // Medium gas prices
      case 'fantom': return 0.1; // Very low gas prices
      default: return 1;
    }
  }
}