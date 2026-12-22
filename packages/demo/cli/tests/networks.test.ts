import { ConnectorFactory } from '@switchboard/oracle-service';
import { getListedNetworkGroups } from '../src/commands/networks';

describe('Demo CLI networks command', () => {
  it('derives every listed chain from the ConnectorFactory registry with a working connector', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { groups, unknownCategory } = getListedNetworkGroups();
      expect(unknownCategory).toBeUndefined();
      expect(groups.length).toBeGreaterThan(0);

      const listedNames = groups.flatMap((group) => group.chains.map((chain) => chain.name));
      expect(listedNames.length).toBeGreaterThan(0);
      expect(new Set(listedNames).size).toBe(listedNames.length);

      for (const name of listedNames) {
        expect(ConnectorFactory.isSupported(name)).toBe(true);
        expect(ConnectorFactory.hasWorkingConnector(name)).toBe(true);
        const connector = ConnectorFactory.createConnector(name, 'https://rpc.example.invalid');
        expect(connector.getChainName()).toBe(name);
      }

      // Custom/placeholder chains without a dedicated connector must not be listed
      expect(listedNames).not.toContain('starknet');
      expect(listedNames).not.toContain('flow');
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('filters testnet and mainnet groups cleanly', () => {
    const testnetGroups = getListedNetworkGroups({ testnet: true }).groups;
    expect(testnetGroups.every((group) => group.chains.every((c) => c.isTestnet))).toBe(true);

    const mainnetGroups = getListedNetworkGroups({ mainnet: true }).groups;
    expect(mainnetGroups.every((group) => group.chains.every((c) => !c.isTestnet))).toBe(true);
  });
});
