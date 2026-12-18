import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { expect } from "chai";
import { Coordinator } from "../target/types/coordinator";

const { Keypair, PublicKey, SystemProgram } = anchor.web3;
type PublicKey = anchor.web3.PublicKey;

// One test (or more) per instruction of the coordinator program.
// Run with `anchor test --provider.cluster localnet` (see README.md).
describe("coordinator", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.Coordinator as Program<Coordinator>;
  const authority = provider.wallet.publicKey;

  const leBytes = (value: number, size: 4 | 8): Uint8Array => {
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    // Test values stay below 2^32, so the high half of a u64 is zero.
    view.setUint32(0, value, true);
    return bytes;
  };

  const pda = (seed: string, value: number, size: 4 | 8): PublicKey =>
    PublicKey.findProgramAddressSync(
      [anchor.utils.bytes.utf8.encode(seed), leBytes(value, size)],
      program.programId
    )[0];

  const chainSync = (chainId: number, blockNumber: number) => ({
    chainId,
    blockNumber: new BN(blockNumber),
    stateHash: Array.from({ length: 32 }, (_, i) => (i * chainId) % 256),
  });

  const expectError = async (call: Promise<unknown>, code: string) => {
    try {
      await call;
    } catch (err) {
      expect(String(err)).to.contain(code);
      return;
    }
    expect.fail(`expected the transaction to fail with ${code}`);
  };

  it("initialize", async () => {
    const signature = await program.methods
      .initialize()
      .accounts({ authority })
      .rpc({ commitment: "confirmed" });
    expect(signature).to.be.a("string");
  });

  describe("sync_state", () => {
    const syncId = 7;

    it("records the synced chains in the sync PDA", async () => {
      const chainStates = [chainSync(1, 100), chainSync(137, 200)];
      await program.methods
        .syncState({ syncId: new BN(syncId), chainStates })
        .accountsPartial({
          syncAccount: pda("sync", syncId, 8),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const status = await program.account.syncStatus.fetch(pda("sync", syncId, 8));
      expect(status.syncId.toNumber()).to.equal(syncId);
      expect(status.chainCount).to.equal(2);
      expect(status.successfullySynced).to.equal(2);
      expect(status.isStreaming).to.equal(true);
      expect(status.recentChains[1].chainId).to.equal(137);
      expect(status.recentChains[1].blockNumber.toNumber()).to.equal(200);
    });

    it("rejects an empty list of chain states", async () => {
      await expectError(
        program.methods
          .syncState({ syncId: new BN(8), chainStates: [] })
          .accountsPartial({
            syncAccount: pda("sync", 8, 8),
            authority,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "NoChainStates"
      );
    });
  });

  it("coordinate_unlimited_chains", async () => {
    const coordination = Keypair.generate();
    const chains = [chainSync(1, 10), chainSync(2, 20), chainSync(3, 30)];
    await program.methods
      .coordinateUnlimitedChains(chains)
      .accountsPartial({
        coordinationAccount: coordination.publicKey,
        authority,
        systemProgram: SystemProgram.programId,
      })
      .signers([coordination])
      .rpc({ commitment: "confirmed" });

    const state = await program.account.unlimitedCoordinationState.fetch(coordination.publicKey);
    expect(state.totalChains).to.equal(3);
    expect(state.batchesProcessed).to.equal(1);
  });

  describe("register_chain", () => {
    const chainConfig = {
      chainId: 42161,
      name: "arbitrum-one",
      chainType: { arbitrum: {} },
      coordinationPriority: 1,
    };

    it("creates the chain registry PDA", async () => {
      await program.methods
        .registerChain(chainConfig)
        .accountsPartial({
          registryAccount: pda("chain", chainConfig.chainId, 4),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const registry = await program.account.chainRegistry.fetch(pda("chain", chainConfig.chainId, 4));
      expect(registry.chainId).to.equal(chainConfig.chainId);
      expect(registry.chainName).to.equal("arbitrum-one");
      expect(registry.chainType).to.deep.equal({ arbitrum: {} });
      expect(registry.isActive).to.equal(true);
    });

    it("rejects registering the same chain twice", async () => {
      await expectError(
        program.methods
          .registerChain(chainConfig)
          .accountsPartial({
            registryAccount: pda("chain", chainConfig.chainId, 4),
            authority,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "already in use"
      );
    });
  });

  it("sync_state_with_fee", async () => {
    const treasury = Keypair.generate().publicKey;
    const signature = await program.methods
      .syncStateWithFee(new BN(1_000_000))
      .accountsPartial({ user: authority, treasury, systemProgram: SystemProgram.programId })
      .rpc({ commitment: "confirmed" });
    expect(signature).to.be.a("string");
  });
});
