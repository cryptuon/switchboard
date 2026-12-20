import { ConnectorFactory } from '../src/connector-factory';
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
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const chain of chains) {
        const connector = ConnectorFactory.createConnector(chain, RPC_URL);
        expect(connector.getChainName()).toBe(chain);
        expect(connector.getChainId()).toBe(ConnectorFactory.getChainConfig(chain)?.chainId);
      }
    } finally {
      warn.mockRestore();
    }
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
