import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { createHash } from "crypto";
import { expect } from "chai";
import { Coordinator } from "../target/types/coordinator";

const { Keypair, PublicKey, SystemProgram } = anchor.web3;
type PublicKey = anchor.web3.PublicKey;

// One test (or more) per instruction of the coordinator program.
// Run with `anchor test --validator legacy --provider.cluster localnet` (see README.md).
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

  const transactionOf = (signature: string) =>
    provider.connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });

  // Events and accounts carry the slot instead of an on-chain latency (#2).
  const expectSlotOnly = async (signature: string, eventName: string) => {
    const tx = await transactionOf(signature);
    const parser = new anchor.EventParser(program.programId, program.coder);
    const event = Array.from(parser.parseLogs(tx?.meta?.logMessages ?? [])).find((e) => e.name === eventName);
    expect(event, eventName).to.not.equal(undefined);
    expect(event!.data.slot.toNumber()).to.equal(tx!.slot);
    for (const field of ["processingTimeMs", "totalProcessingTimeMs", "averageTimePerChainMs", "targetMet"]) {
      expect(event!.data).to.not.have.property(field);
    }
    return tx!.slot;
  };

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
      const signature = await program.methods
        .syncState({ syncId: new BN(syncId), chainStates })
        .accountsPartial({
          syncAccount: pda("sync", syncId, 8),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const status = await program.account.syncStatus.fetch(pda("sync", syncId, 8));
      expect(status.syncId.toNumber()).to.equal(syncId);
      const batch = createHash("sha256");
      for (const chain of chainStates) {
        batch.update(leBytes(chain.chainId, 4)).update(chain.blockNumber.toBuffer("le", 8));
      }
      expect(status.batchHash).to.deep.equal(Array.from(batch.digest()));
      expect(status.chainCount).to.equal(2);
      expect(status.successfullySynced).to.equal(2);
      expect(status.isStreaming).to.equal(true);
      expect(status.recentChains[1].chainId).to.equal(137);
      expect(status.recentChains[1].blockNumber.toNumber()).to.equal(200);
      expect(status.slot.toNumber()).to.equal(await expectSlotOnly(signature, "stateSynchronized"));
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

  describe("coordinate_unlimited_chains", () => {
    const coordinate = (chains: ReturnType<typeof chainSync>[], coordination = Keypair.generate()) =>
      program.methods
        .coordinateUnlimitedChains(chains)
        .accountsPartial({
          coordinationAccount: coordination.publicKey,
          authority,
          systemProgram: SystemProgram.programId,
        })
        .signers([coordination])
        .rpc({ commitment: "confirmed" });

    it("records the coordination and its slot", async () => {
      const coordination = Keypair.generate();
      const signature = await coordinate([chainSync(1, 10), chainSync(2, 20), chainSync(3, 30)], coordination);

      const state = await program.account.unlimitedCoordinationState.fetch(coordination.publicKey);
      expect(state.totalChains).to.equal(3);
      expect(state.batchesProcessed).to.equal(1);
      expect(state.slot.toNumber()).to.equal(await expectSlotOnly(signature, "unlimitedCoordination"));
    });

    it("rejects an empty list instead of panicking", async () => {
      await expectError(coordinate([]), "NoChainStates");
    });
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
