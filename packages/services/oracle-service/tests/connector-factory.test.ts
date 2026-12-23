import { ConnectorFactory } from '../src/connector-factory';
import { AptosConnector } from '../src/connectors/aptos-connector';
import { CosmosConnector } from '../src/connectors/cosmos-connector';
import { SuiConnector } from '../src/connectors/sui-connector';
import { NEARConnector } from '../src/connectors/near-connector';

// Construct only: no connector here calls connect(), so no network is used.
const RPC_URL = 'https://rpc.example.invalid';

describe('ConnectorFactory registry', () => {
  const chains = ConnectorFactory.getSupportedChains().all;

  it('gives every registered chain its own chain id', () => {
    const byId = new Map<number, string[]>();
    for (const chain of chains) {
      const chainId = ConnectorFactory.getChainConfig(chain)?.chainId;
      expect(typeof chainId).toBe('number');
      byId.set(chainId!, [...(byId.get(chainId!) ?? []), chain]);
    }
    const duplicates = [...byId.entries()].filter(([, names]) => names.length > 1);
    expect(duplicates).toEqual([]);
  });

  it('can construct a connector for every registered chain', () => {
    for (const chain of chains) {
      const connector = ConnectorFactory.createConnector(chain, RPC_URL);
      expect(connector.getChainName()).toBe(chain);
      expect(connector.getChainId()).toBe(ConnectorFactory.getChainConfig(chain)?.chainId);
    }
  });

  it('routes every non-EVM chain to its RPC connector', () => {
    const expected = {
      near: NEARConnector,
      'near-testnet': NEARConnector,
      cosmos: CosmosConnector,
      'cosmos-testnet': CosmosConnector,
      celestia: CosmosConnector,
      aptos: AptosConnector,
      'aptos-testnet': AptosConnector,
      sui: SuiConnector,
      'sui-testnet': SuiConnector
    };
    const nonEvm = chains.filter(chain => ConnectorFactory.getNetworkType(chain) !== 'evm');
    expect(nonEvm.sort()).toEqual(Object.keys(expected).sort());
    for (const [chain, Connector] of Object.entries(expected)) {
      expect(ConnectorFactory.createConnector(chain, RPC_URL)).toBeInstanceOf(Connector);
    }
  });

  it.each([
    'goerli', 'arbitrum-goerli', 'optimism-goerli', 'base-goerli', 'mumbai',
    'fantom', 'fantom-testnet', 'celo-alfajores', 'heco', 'harmony', 'velas',
    'milkomeda', 'terra', 'starknet', 'flow', 'kroma', 'polygonzkevm', 'evmos'
  ])('rejects %s and omits it from all categories', chain => {
    expect(ConnectorFactory.isSupported(chain)).toBe(false);
    expect(Object.values(ConnectorFactory.getSupportedChains()).flat()).not.toContain(chain);
    expect(() => ConnectorFactory.createConnector(chain, RPC_URL)).toThrow(
      `Unsupported chain: ${chain}`
    );
  });

  it('keeps testnet ids apart from their mainnets', () => {
    const pairs: Array<[string, string]> = [
      ['near', 'near-testnet'],
      ['cosmos', 'cosmos-testnet'],
      ['sui', 'sui-testnet'],
      ['aptos', 'aptos-testnet']
    ];
    for (const [mainnet, testnet] of pairs) {
      const mainnetId = ConnectorFactory.getChainConfig(mainnet)!.chainId!;
      expect(ConnectorFactory.getChainConfig(testnet)!.chainId).toBe(mainnetId + 1000);
    }
  });

  it('builds the NEAR testnet connector with its own id', () => {
    const connector = ConnectorFactory.createConnector('near-testnet', RPC_URL);
    expect(connector).toBeInstanceOf(NEARConnector);
    expect(connector.getChainId()).not.toBe(ConnectorFactory.getChainConfig('near')!.chainId);
  });

  it('keeps klaytn as an alias for Kaia', () => {
    const connector = ConnectorFactory.createConnector('klaytn', RPC_URL);
    expect(connector.getChainName()).toBe('kaia');
    expect(connector.getChainId()).toBe(8217);
    expect(chains).not.toContain('klaytn');
  });

  it('accepts avalanche-fuji as an alias of fuji without listing it twice', () => {
    expect(ConnectorFactory.isSupported('avalanche-fuji')).toBe(true);
    expect(ConnectorFactory.isTestnet('avalanche-fuji')).toBe(true);
    const connector = ConnectorFactory.createConnector('Avalanche-Fuji', RPC_URL);
    expect(connector.getChainName()).toBe('fuji');
    expect(connector.getChainId()).toBe(43113);
    expect(chains).toContain('fuji');
    expect(chains).not.toContain('avalanche-fuji');
  });

  it('does not register solana-devnet as a source chain', () => {
    expect(ConnectorFactory.isSupported('solana-devnet')).toBe(false);
    expect(() => ConnectorFactory.createConnector('solana-devnet', RPC_URL)).toThrow(
      'Unsupported chain: solana-devnet'
    );
  });
});
