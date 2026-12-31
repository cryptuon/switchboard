import { chainKey, isCaip2, isLocalCaip2 } from '../src/caip2';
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
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const chain of chains) {
        const connector = ConnectorFactory.createConnector(chain, RPC_URL);
        expect(connector.getChainName()).toBe(chain);
        expect(connector.getChainId()).toBe(ConnectorFactory.getChainConfig(chain)?.chainId);
        expect(connector.getCaip2()).toBe(ConnectorFactory.getCaip2(chain));
      }
    } finally {
      warn.mockRestore();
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

  it('gives every registered chain its own well-formed CAIP-2 id', () => {
    const byCaip2 = new Map<string, string[]>();
    for (const chain of chains) {
      const caip2 = ConnectorFactory.getCaip2(chain)!;
      expect([chain, caip2, isCaip2(caip2)]).toEqual([chain, caip2, true]);
      byCaip2.set(caip2, [...(byCaip2.get(caip2) ?? []), chain]);
    }
    const duplicates = [...byCaip2.entries()].filter(([, names]) => names.length > 1);
    expect(duplicates).toEqual([]);
  });

  it('uses eip155 with the numeric chain id for exactly the EVM chains', () => {
    for (const chain of chains) {
      const caip2 = ConnectorFactory.getCaip2(chain)!;
      if (ConnectorFactory.getNetworkType(chain) === 'evm') {
        expect(caip2).toBe(`eip155:${ConnectorFactory.getChainConfig(chain)!.chainId}`);
      } else {
        expect(caip2).not.toMatch(/^eip155:/);
      }
    }
  });

  it('uses the ids of the CAIP-2 namespaces for the other chains', () => {
    const expected: Record<string, string> = {
      cosmos: 'cosmos:cosmoshub-4',
      celestia: 'cosmos:celestia',
      'cosmos-testnet': 'cosmos:provider',
      sui: 'sui:mainnet',
      'sui-testnet': 'sui:testnet',
      aptos: 'aptos:1',
      'aptos-testnet': 'aptos:2'
    };
    for (const [chain, caip2] of Object.entries(expected)) {
      expect([chain, ConnectorFactory.getCaip2(chain)]).toEqual([chain, caip2]);
    }
  });

  it('marks only the NEAR ids as project-local', () => {
    const local = chains.filter(chain => isLocalCaip2(ConnectorFactory.getCaip2(chain)!));
    expect(local).toEqual(['near', 'near-testnet']);
  });

  it('resolves aliases and returns null for unknown chains in getCaip2', () => {
    expect(ConnectorFactory.getCaip2('Avalanche-Fuji')).toBe('eip155:43113');
    expect(ConnectorFactory.getCaip2('solana-devnet')).toBeNull();
  });
});

describe('isCaip2', () => {
  it.each(['eip155:1', 'eip155:11297108109', 'cosmos:cosmoshub-4', 'starknet:SN_MAIN', `abcdefgh:${'x'.repeat(32)}`])(
    'accepts %s',
    id => expect(isCaip2(id)).toBe(true)
  );

  it.each([
    '',
    'eip155',
    'eip155:',
    ':1',
    'ab:1',
    'abcdefghi:1',
    'EIP155:1',
    'eip155:1:2',
    'eip155:1 ',
    'eip155:1\n',
    'near_x:1',
    `abc:${'x'.repeat(33)}`
  ])('rejects %j', id => expect(isCaip2(id)).toBe(false));
});

describe('chainKey', () => {
  // printf 'eip155:1' | sha256sum
  it('is the SHA-256 of the CAIP-2 string', () => {
    expect(chainKey('eip155:1').toString('hex')).toBe('1a290b3d78267165e501197cddf6d8db78c2205ba2b7a871167f78594f9b7d57');
  });

  it('refuses a string that is not a CAIP-2 id', () => {
    expect(() => chainKey('ethereum')).toThrow('Not a CAIP-2 chain id: "ethereum"');
  });
});
