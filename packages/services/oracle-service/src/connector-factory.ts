/**
 * Connector Factory
 *
 * Creates appropriate connector instances for all supported blockchain networks
 */

import { BaseConnector, ChainConnectorConfig } from './connectors/base-connector';
import { EVMConnector } from './connectors/evm-connector';
import { NEARConnector } from './connectors/near-connector';
import { AptosConnector } from './connectors/aptos-connector';
import { SuiConnector } from './connectors/sui-connector';
import { CosmosConnector } from './connectors/cosmos-connector';

interface ChainConfig {
  chainId?: number;
  /** CAIP-2 chain id, e.g. `eip155:1`. */
  caip2: string;
  networkType?: string;
  isTestnet?: boolean;
}

export class ConnectorFactory {
  /**
   * Chains outside the EVM have no official numeric chain id, so they use
   * synthetic ids: 9999xxxx for mainnets, and the mainnet id plus 1000 for
   * their testnets. They are used off-chain only.
   *
   * `caip2` is the chain's CAIP-2 id. It keys on-chain state (its SHA-256 is the
   * PDA seed), so every entry must have its own; see tests/connector-factory.test.ts.
   * NEAR has no registered namespace, so its entries use the project-local
   * `x-local` one. See docs/CHAIN_IDS.md.
   */
  private static chainConfigurations: { [chainName: string]: ChainConfig } = {
    // EVM Chains
    'ethereum': { chainId: 1, caip2: 'eip155:1', networkType: 'evm' },
    'polygon': { chainId: 137, caip2: 'eip155:137', networkType: 'evm' },
    'arbitrum': { chainId: 42161, caip2: 'eip155:42161', networkType: 'evm' },
    'optimism': { chainId: 10, caip2: 'eip155:10', networkType: 'evm' },
    'bsc': { chainId: 56, caip2: 'eip155:56', networkType: 'evm' },
    'avalanche': { chainId: 43114, caip2: 'eip155:43114', networkType: 'evm' },
    'fantom': { chainId: 250, caip2: 'eip155:250', networkType: 'evm' },

    // Layer 2 Solutions (EVM-compatible)
    'base': { chainId: 8453, caip2: 'eip155:8453', networkType: 'evm' },
    'zksync': { chainId: 324, caip2: 'eip155:324', networkType: 'evm' },
    'polygonzkevm': { chainId: 1101, caip2: 'eip155:1101', networkType: 'evm' },
    'linea': { chainId: 59144, caip2: 'eip155:59144', networkType: 'evm' },
    'mantle': { chainId: 5000, caip2: 'eip155:5000', networkType: 'evm' },
    'scroll': { chainId: 534352, caip2: 'eip155:534352', networkType: 'evm' },

    // Alternative Layer 1s
    'near': { chainId: 99990001, caip2: 'x-local:near-mainnet', networkType: 'near' },
    'cosmos': { chainId: 99990002, caip2: 'cosmos:cosmoshub-4', networkType: 'cosmos' },
    'terra': { chainId: 99990003, caip2: 'cosmos:phoenix-1', networkType: 'cosmos' },
    'sui': { chainId: 99990004, caip2: 'sui:mainnet', networkType: 'move' },
    'aptos': { chainId: 99990005, caip2: 'aptos:1', networkType: 'move' },

    // Emerging Networks
    'celestia': { chainId: 99990006, caip2: 'cosmos:celestia', networkType: 'cosmos' },
    'starknet': { chainId: 99990007, caip2: 'starknet:SN_MAIN', networkType: 'custom' },
    'flow': { chainId: 99990008, caip2: 'flow:mainnet', networkType: 'custom' },
    'heco': { chainId: 128, caip2: 'eip155:128', networkType: 'evm' },
    'kroma': { chainId: 255, caip2: 'eip155:255', networkType: 'evm' },
    'celo': { chainId: 42220, caip2: 'eip155:42220', networkType: 'evm' },
    'gnosis': { chainId: 100, caip2: 'eip155:100', networkType: 'evm' },
    'moonbeam': { chainId: 1284, caip2: 'eip155:1284', networkType: 'evm' },
    'harmony': { chainId: 1666600000, caip2: 'eip155:1666600000', networkType: 'evm' },

    // Additional Networks
    'cronos': { chainId: 25, caip2: 'eip155:25', networkType: 'evm' },
    'aurora': { chainId: 1313161554, caip2: 'eip155:1313161554', networkType: 'evm' },
    'evmos': { chainId: 9001, caip2: 'eip155:9001', networkType: 'evm' },
    'kava': { chainId: 2222, caip2: 'eip155:2222', networkType: 'evm' },
    'klaytn': { chainId: 8217, caip2: 'eip155:8217', networkType: 'evm' },
    'oasis': { chainId: 42262, caip2: 'eip155:42262', networkType: 'evm' },
    'telos': { chainId: 40, caip2: 'eip155:40', networkType: 'evm' },
    'fuse': { chainId: 122, caip2: 'eip155:122', networkType: 'evm' },
    'moonriver': { chainId: 1285, caip2: 'eip155:1285', networkType: 'evm' },
    'milkomeda': { chainId: 2001, caip2: 'eip155:2001', networkType: 'evm' },
    'metis': { chainId: 1088, caip2: 'eip155:1088', networkType: 'evm' },
    'boba': { chainId: 288, caip2: 'eip155:288', networkType: 'evm' },
    'syscoin': { chainId: 57, caip2: 'eip155:57', networkType: 'evm' },
    'velas': { chainId: 106, caip2: 'eip155:106', networkType: 'evm' },
    'elastos': { chainId: 20, caip2: 'eip155:20', networkType: 'evm' },
    'iotex': { chainId: 4689, caip2: 'eip155:4689', networkType: 'evm' },

    // Testnets - Development Mode Networks
    'goerli': { chainId: 5, caip2: 'eip155:5', networkType: 'evm', isTestnet: true },
    'sepolia': { chainId: 11155111, caip2: 'eip155:11155111', networkType: 'evm', isTestnet: true },
    'mumbai': { chainId: 80001, caip2: 'eip155:80001', networkType: 'evm', isTestnet: true },
    'fuji': { chainId: 43113, caip2: 'eip155:43113', networkType: 'evm', isTestnet: true },
    'arbitrum-goerli': { chainId: 421613, caip2: 'eip155:421613', networkType: 'evm', isTestnet: true },
    'optimism-goerli': { chainId: 420, caip2: 'eip155:420', networkType: 'evm', isTestnet: true },
    'base-goerli': { chainId: 84531, caip2: 'eip155:84531', networkType: 'evm', isTestnet: true },
    'bsc-testnet': { chainId: 97, caip2: 'eip155:97', networkType: 'evm', isTestnet: true },
    'fantom-testnet': { chainId: 4002, caip2: 'eip155:4002', networkType: 'evm', isTestnet: true },
    'celo-alfajores': { chainId: 44787, caip2: 'eip155:44787', networkType: 'evm', isTestnet: true },

    // Non-EVM Testnets (mainnet id + 1000). Solana is the coordination layer
    // (solana-integration.ts), not a source chain, so it has no entry here.
    'near-testnet': { chainId: 99991001, caip2: 'x-local:near-testnet', networkType: 'near', isTestnet: true },
    'cosmos-testnet': { chainId: 99991002, caip2: 'cosmos:provider', networkType: 'cosmos', isTestnet: true },
    'sui-testnet': { chainId: 99991004, caip2: 'sui:testnet', networkType: 'move', isTestnet: true },
    'aptos-testnet': { chainId: 99991005, caip2: 'aptos:2', networkType: 'move', isTestnet: true }
  };

  /** Other names accepted for a registered chain (alias -> registry name). */
  private static chainAliases: { [alias: string]: string } = {
    'avalanche-fuji': 'fuji'
  };

  /**
   * Resolve a chain name or alias to its registry name (lower case).
   */
  static resolveChainName(chainName: string): string {
    const name = chainName.toLowerCase();
    return this.chainAliases[name] ?? name;
  }

  /**
   * Create a connector for the specified chain
   */
  static createConnector(chainName: string, rpcUrl: string): BaseConnector {
    const name = this.resolveChainName(chainName);
    const chainConfig = this.chainConfigurations[name];

    if (!chainConfig) {
      throw new Error(`Unsupported chain: ${chainName}`);
    }

    const config: ChainConnectorConfig = {
      rpcUrl,
      chainId: chainConfig.chainId!,
      caip2: chainConfig.caip2,
      networkType: (chainConfig.networkType as "evm" | "near" | "cosmos" | "move" | "wasm" | "custom") || "custom",
      chainName: name
    };

    return this.createConnectorByType(config);
  }

  /**
   * Create connector based on network type
   */
  private static createConnectorByType(config: ChainConnectorConfig): BaseConnector {
    switch (config.networkType) {
      case 'evm':
        return new EVMConnector(config);

      case 'near':
        return new NEARConnector(config);

      case 'move':
        // Aptos reads its fullnode REST API, Sui its GraphQL RPC service.
        if (config.chainName.toLowerCase().startsWith('aptos')) {
          return new AptosConnector(config);
        }
        if (config.chainName.toLowerCase().startsWith('sui')) {
          return new SuiConnector(config);
        }
        throw new Error(`No connector for Move chain: ${config.chainName}`);

      case 'cosmos':
        return new CosmosConnector(config);

      case 'custom':
        // For now, use EVM connector for custom networks that might be EVM-compatible
        // In the future, implement specific connectors for StarkNet, Flow, etc.
        console.warn(`Using EVM connector for custom network: ${config.chainName}`);
        return new EVMConnector({ ...config, networkType: 'evm' });

      default:
        throw new Error(`Unsupported network type: ${config.networkType}`);
    }
  }

  /**
   * Get all supported chains by category
   */
  static getSupportedChains(): { [category: string]: string[] } {
    const chains = Object.keys(this.chainConfigurations);

    return {
      evm: chains.filter(chain => this.chainConfigurations[chain].networkType === 'evm'),
      layer2: ['base', 'zksync', 'polygonzkevm', 'linea', 'mantle', 'scroll', 'arbitrum', 'optimism'],
      'alt-l1': chains.filter(chain =>
        ['near', 'cosmos', 'move'].includes(this.chainConfigurations[chain].networkType!)
      ),
      emerging: ['celestia', 'starknet', 'flow', 'kroma', 'celo', 'gnosis'],
      testnet: chains.filter(chain => this.chainConfigurations[chain].isTestnet === true),
      mainnet: chains.filter(chain => !this.chainConfigurations[chain].isTestnet),
      devMode: chains.filter(chain => this.chainConfigurations[chain].isTestnet === true),
      prodMode: chains.filter(chain => !this.chainConfigurations[chain].isTestnet),
      all: chains
    };
  }

  /**
   * Check if a chain is supported
   */
  static isSupported(chainName: string): boolean {
    return this.resolveChainName(chainName) in this.chainConfigurations;
  }

  /**
   * Check whether a registered chain has a dedicated working connector
   * (excluding placeholder 'custom' entries such as starknet/flow).
   */
  static hasWorkingConnector(chainName: string): boolean {
    const config = this.chainConfigurations[this.resolveChainName(chainName)];
    if (!config) {
      return false;
    }
    return (
      config.networkType === 'evm' ||
      config.networkType === 'near' ||
      config.networkType === 'move' ||
      config.networkType === 'cosmos'
    );
  }

  /**
   * Check if a chain is a testnet
   */
  static isTestnet(chainName: string): boolean {
    const config = this.chainConfigurations[this.resolveChainName(chainName)];
    return config?.isTestnet === true;
  }

  /**
   * Get development mode networks
   */
  static getDevModeNetworks(): string[] {
    return this.getSupportedChains().devMode;
  }

  /**
   * Get production mode networks
   */
  static getProdModeNetworks(): string[] {
    return this.getSupportedChains().prodMode;
  }

  /**
   * Get chain configuration
   */
  static getChainConfig(chainName: string): Partial<ChainConnectorConfig> | null {
    const config = this.chainConfigurations[this.resolveChainName(chainName)];
    if (config) {
      // Create a properly typed copy
      return {
        ...config,
        networkType: (config.networkType as "evm" | "near" | "cosmos" | "move" | "wasm" | "custom") || "custom"
      };
    }
    return null;
  }

  /**
   * Get the CAIP-2 chain id for a chain, e.g. `eip155:1`
   */
  static getCaip2(chainName: string): string | null {
    return this.chainConfigurations[this.resolveChainName(chainName)]?.caip2 ?? null;
  }

  /**
   * Get network type for a chain
   */
  static getNetworkType(chainName: string): string | null {
    const config = this.getChainConfig(chainName);
    return config?.networkType || null;
  }

  /**
   * Create multiple connectors at once
   */
  static createMultipleConnectors(chainsConfig: { [chainName: string]: string }): { [chainName: string]: BaseConnector } {
    const connectors: { [chainName: string]: BaseConnector } = {};

    for (const [chainName, rpcUrl] of Object.entries(chainsConfig)) {
      try {
        connectors[chainName] = this.createConnector(chainName, rpcUrl);
        console.log(`✅ Created connector for ${chainName}`);
      } catch (error) {
        console.warn(`⚠️ Failed to create connector for ${chainName}:`, error);
      }
    }

    return connectors;
  }

  /**
   * Validate RPC URL format for a chain
   */
  static validateRpcUrl(chainName: string, rpcUrl: string): boolean {
    if (!rpcUrl || typeof rpcUrl !== 'string') {
      return false;
    }

    // Basic URL validation
    if (!rpcUrl.startsWith('http://') && !rpcUrl.startsWith('https://')) {
      return false;
    }

    const networkType = this.getNetworkType(chainName);

    // Network-specific validations
    switch (networkType) {
      case 'near':
        // NEAR RPCs typically don't have specific requirements beyond HTTPS
        return rpcUrl.startsWith('https://');

      case 'move':
        // Sui and Aptos RPCs
        if (chainName === 'sui') {
          return rpcUrl.includes('sui.io') || rpcUrl.includes('localhost');
        }
        if (chainName === 'aptos') {
          return rpcUrl.includes('aptoslabs.com') || rpcUrl.includes('localhost');
        }
        return true;

      case 'cosmos':
        // Cosmos RPCs don't have specific requirements
        return true;

      case 'evm':
      default:
        // EVM RPCs - most flexible
        return true;
    }
  }
}