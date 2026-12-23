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

  const pda = (seed: string, value: Uint8Array): PublicKey =>
    PublicKey.findProgramAddressSync([anchor.utils.bytes.utf8.encode(seed), value], program.programId)[0];

  const syncPda = (syncId: number): PublicKey => {
    const bytes = new Uint8Array(8);
    // Test values stay below 2^32, so the high half of the u64 is zero.
    new DataView(bytes.buffer).setUint32(0, syncId, true);
    return pda("sync", bytes);
  };

  // The program computes this key itself; the test derives it independently.
  const chainKey = (caip2: string): Uint8Array =>
    Uint8Array.from(createHash("sha256").update(caip2, "utf8").digest());

  const chainPda = (caip2: string): PublicKey => pda("chain", chainKey(caip2));

  const chainSync = (caip2: string, blockNumber: number) => ({
    caip2,
    blockNumber: new BN(blockNumber),
    stateHash: Array.from({ length: 32 }, (_, i) => (i * blockNumber) % 256),
  });

  const invalidIds = ["", "ethereum", "EIP155:1", "eip155:", "ab:1", "eip155:1:2", `eip155:${"1".repeat(33)}`];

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
      const chainStates = [chainSync("eip155:1", 100), chainSync("sui:mainnet", 200)];
      const signature = await program.methods
        .syncState({ syncId: new BN(syncId), chainStates })
        .accountsPartial({
          syncAccount: syncPda(syncId),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const status = await program.account.syncStatus.fetch(syncPda(syncId));
      expect(status.syncId.toNumber()).to.equal(syncId);
      const batch = createHash("sha256");
      for (const chain of chainStates) {
        batch.update(chainKey(chain.caip2)).update(chain.blockNumber.toBuffer("le", 8));
      }
      expect(status.batchHash).to.deep.equal(Array.from(batch.digest()));
      expect(status.chainCount).to.equal(2);
      expect(status.successfullySynced).to.equal(2);
      expect(status.isStreaming).to.equal(true);
      expect(status.recentChains).to.have.length(2);
      expect(status.recentChains[1].chainKey).to.deep.equal(Array.from(chainKey("sui:mainnet")));
      expect(status.recentChains[1].blockNumber.toNumber()).to.equal(200);
      expect(status.slot.toNumber()).to.equal(await expectSlotOnly(signature, "stateSynchronized"));
    });

    it("replaces the chains of the previous sync", async () => {
      await program.methods
        .syncState({ syncId: new BN(syncId), chainStates: [chainSync("aptos:1", 300)] })
        .accountsPartial({
          syncAccount: syncPda(syncId),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const status = await program.account.syncStatus.fetch(syncPda(syncId));
      expect(status.recentChains.map((c) => c.chainKey)).to.deep.equal([Array.from(chainKey("aptos:1"))]);
    });

    it("rejects a chain id that is not CAIP-2", async () => {
      await expectError(
        program.methods
          .syncState({ syncId: new BN(9), chainStates: [chainSync("99990004", 1)] })
          .accountsPartial({
            syncAccount: syncPda(9),
            authority,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "InvalidChainId"
      );
    });

    it("rejects an empty list of chain states", async () => {
      await expectError(
        program.methods
          .syncState({ syncId: new BN(8), chainStates: [] })
          .accountsPartial({
            syncAccount: syncPda(8),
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
      const signature = await coordinate(
        [chainSync("eip155:1", 10), chainSync("eip155:10", 20), chainSync("cosmos:cosmoshub-4", 30)],
        coordination
      );

      const state = await program.account.unlimitedCoordinationState.fetch(coordination.publicKey);
      expect(state.totalChains).to.equal(3);
      expect(state.batchesProcessed).to.equal(1);
      expect(state.slot.toNumber()).to.equal(await expectSlotOnly(signature, "unlimitedCoordination"));
    });

    it("rejects a chain id that is not CAIP-2", async () => {
      await expectError(coordinate([chainSync("eip155:1", 10), chainSync("eip155", 20)]), "InvalidChainId");
    });

    it("rejects an empty list instead of panicking", async () => {
      await expectError(coordinate([]), "NoChainStates");
    });
  });

  describe("register_chain", () => {
    const chainConfig = {
      caip2: "eip155:42161",
      name: "arbitrum-one",
      chainType: { arbitrum: {} },
      coordinationPriority: 1,
    };

    it("creates the chain registry PDA and stores the CAIP-2 id", async () => {
      await program.methods
        .registerChain(chainConfig)
        .accountsPartial({
          registryAccount: chainPda(chainConfig.caip2),
          authority,
          systemProgram: SystemProgram.programId,
        })
        .rpc({ commitment: "confirmed" });

      const registry = await program.account.chainRegistry.fetch(chainPda(chainConfig.caip2));
      expect(registry.caip2).to.equal("eip155:42161");
      expect(registry.chainKey).to.deep.equal(Array.from(chainKey("eip155:42161")));
      expect(registry.chainName).to.equal("arbitrum-one");
      expect(registry.chainType).to.deep.equal({ arbitrum: {} });
      expect(registry.isActive).to.equal(true);
    });

    it("accepts an EVM chain id above 32 bits and the longest CAIP-2 id", async () => {
      for (const caip2 of ["eip155:11297108109", `abcdefgh:${"x".repeat(32)}`]) {
        await program.methods
          .registerChain({ ...chainConfig, caip2 })
          .accountsPartial({
            registryAccount: chainPda(caip2),
            authority,
            systemProgram: SystemProgram.programId,
          })
          .rpc({ commitment: "confirmed" });
        expect((await program.account.chainRegistry.fetch(chainPda(caip2))).caip2).to.equal(caip2);
      }
    });

    it("rejects an account derived from another chain's id", async () => {
      await expectError(
        program.methods
          .registerChain({ ...chainConfig, caip2: "eip155:10" })
          .accountsPartial({
            registryAccount: chainPda("eip155:8453"),
            authority,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
        "ConstraintSeeds"
      );
    });

    it("rejects ids that are not CAIP-2", async () => {
      for (const caip2 of invalidIds) {
        await expectError(
          program.methods
            .registerChain({ ...chainConfig, caip2 })
            .accountsPartial({
              registryAccount: chainPda(caip2),
              authority,
              systemProgram: SystemProgram.programId,
            })
            .rpc(),
          "InvalidChainId"
        );
      }
    });

    it("rejects registering the same chain twice", async () => {
      await expectError(
        program.methods
          .registerChain(chainConfig)
          .accountsPartial({
            registryAccount: chainPda(chainConfig.caip2),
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
