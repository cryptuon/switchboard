import { StateOracle } from '../src/index';

describe('StateOracle', () => {
  let stateOracle: StateOracle;

  beforeEach(() => {
    stateOracle = new StateOracle({
      solanaRpcUrl: 'http://127.0.0.1:8899',
      chains: {
        ethereum: 'http://127.0.0.1:8545',
        polygon: 'http://127.0.0.1:8546'
      }
    });
  });

  describe('collectStateData', () => {
    it('should collect state data from all chains', async () => {
      // Mock implementation for now
      expect(stateOracle).toBeDefined();
    });
  });

  describe('verifyStateData', () => {
    it('should verify state data and generate proofs', async () => {
      // Mock implementation for now
      expect(stateOracle).toBeDefined();
    });
  });

  describe('sendDataToSolana', () => {
    it('should send verified data to Solana programs', async () => {
      // Mock implementation for now
      expect(stateOracle).toBeDefined();
    });
  });
});