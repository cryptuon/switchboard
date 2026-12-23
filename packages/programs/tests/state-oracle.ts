import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { createHash } from "crypto";
import { expect } from "chai";
import { StateOracle } from "../target/types/state_oracle";

const { Keypair, PublicKey, SystemProgram } = anchor.web3;
type PublicKey = anchor.web3.PublicKey;

// One test (or more) per instruction of the state_oracle program.
// Run with `anchor test --validator legacy --provider.cluster localnet` (see README.md).
describe("state-oracle", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.StateOracle as Program<StateOracle>;
  const authority = provider.wallet.publicKey;

  const u32le = (value: number): Uint8Array => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value, true);
    return bytes;
  };

  const statePda = (chainId: number): PublicKey =>
    PublicKey.findProgramAddressSync(
      [anchor.utils.bytes.utf8.encode("state"), u32le(chainId)],
      program.programId
    )[0];

  const chainData = (chainId: number, blockNumber: number) => ({
    chainId,
    blockNumber: new BN(blockNumber),
    blockHash: Buffer.from(Array.from({ length: 32 }, (_, i) => (i + blockNumber) % 256)),
    timestamp: new BN(1_700_000_000 + blockNumber),
    transactions: [
      {
        txHash: Buffer.from([1, 2, 3, 4]),
        fromAddress: Buffer.from([5, 6]),
        toAddress: Buffer.from([7, 8]),
        value: new BN(10),
        gasUsed: new BN(21_000),
        status: 1,
      },
    ],
  });

  const transactionOf = (signature: string) =>
    provider.connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });

  const eventsOf = async (signature: string) => {
    const tx = await transactionOf(signature);
    const logs = tx?.meta?.logMessages ?? [];
    const parser = new anchor.EventParser(program.programId, program.coder);
    return Array.from(parser.parseLogs(logs));
  };

  // Events and accounts carry the slot instead of an on-chain latency (#2).
  const expectSlotOnly = async (signature: string, eventName: string) => {
    const slot = (await transactionOf(signature))!.slot;
    const event = (await eventsOf(signature)).find((e) => e.name === eventName);
    expect(event, eventName).to.not.equal(undefined);
    expect(event!.data.slot.toNumber()).to.equal(slot);
    for (const field of ["processingTimeMs", "isRealtime", "targetMet"]) {
      expect(event!.data).to.not.have.property(field);
    }
    return slot;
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

  describe("verify_state", () => {
    const chainId = 1;

    it("stores the chain state in the state PDA", async () => {
      const data = chainData(chainId, 100);
      const signature = await program.methods
        .verifyState(data, chainId)
        .accountsPartial({ stateAccount: statePda(chainId), authority, systemProgram: SystemProgram.programId })
        .rpc({ commitment: "confirmed" });

      const state = await program.account.chainState.fetch(statePda(chainId));
      expect(state.chainId).to.equal(chainId);
      expect(state.blockNumber.toNumber()).to.equal(100);
      expect(Buffer.from(state.blockHash).equals(data.blockHash)).to.equal(true);
      expect(state.timestamp.toNumber()).to.equal(data.timestamp.toNumber());
      const digest = createHash("sha256")
        .update(u32le(chainId))
        .update(data.blockNumber.toBuffer("le", 8))
        .update(data.timestamp.toBuffer("le", 8))
        .update(data.blockHash)
        .digest();
      expect(state.verificationHash).to.deep.equal(Array.from(digest));
      expect(state.transactionCount).to.equal(1);
      expect(state.isStreaming).to.equal(true);

      const names = (await eventsOf(signature)).map((e) => e.name);
      expect(names).to.include("stateVerified");
      expect(names).to.include("transactionProcessed");

      const slot = await expectSlotOnly(signature, "stateVerified");
      expect(state.lastUpdatedSlot.toNumber()).to.equal(slot);
    });

    it("rejects block number 0", async () => {
      await expectError(
        program.methods
          .verifyState(chainData(2, 0), 2)
          .accountsPartial({ stateAccount: statePda(2), authority, systemProgram: SystemProgram.programId })
          .rpc(),
        "InvalidBlockNumber"
      );
    });

    it("rejects an empty block hash", async () => {
      const data = { ...chainData(3, 5), blockHash: Buffer.alloc(0) };
      await expectError(
        program.methods
          .verifyState(data, 3)
          .accountsPartial({ stateAccount: statePda(3), authority, systemProgram: SystemProgram.programId })
          .rpc(),
        "InvalidBlockHash"
      );
    });
  });

  describe("coordinate_immediate_state", () => {
    const chainId = 1;

    it("advances the block number of an existing chain state", async () => {
      const signature = await program.methods
        .coordinateImmediateState(chainData(chainId, 101))
        .accountsPartial({ stateAccount: statePda(chainId), authority })
        .rpc({ commitment: "confirmed" });

      const state = await program.account.chainState.fetch(statePda(chainId));
      expect(state.blockNumber.toNumber()).to.equal(101);

      const slot = await expectSlotOnly(signature, "immediateCoordination");
      expect(state.lastUpdatedSlot.toNumber()).to.equal(slot);
    });

    it("rejects a block number that does not increase", async () => {
      await expectError(
        program.methods
          .coordinateImmediateState(chainData(chainId, 101))
          .accountsPartial({ stateAccount: statePda(chainId), authority })
          .rpc(),
        "StaleBlockNumber"
      );
    });
  });

  it("coordinate_batch_states", async () => {
    const batch = Keypair.generate();
    const data = [chainData(10, 1), chainData(11, 2), chainData(12, 3)].map((d) => ({
      ...d,
      transactions: [],
    }));
    const signature = await program.methods
      .coordinateBatchStates(data)
      .accountsPartial({ batchAccount: batch.publicKey, authority, systemProgram: SystemProgram.programId })
      .signers([batch])
      .rpc({ commitment: "confirmed" });

    const state = await program.account.batchCoordinationState.fetch(batch.publicKey);
    expect(state.chainCount).to.equal(3);
    expect(state.slot.toNumber()).to.equal(await expectSlotOnly(signature, "batchCoordination"));
    expect(state.chainIds.slice(0, 3)).to.deep.equal([10, 11, 12]);
    expect(state.blockNumbers.slice(0, 3).map((n) => n.toNumber())).to.deep.equal([1, 2, 3]);
  });

  describe("treasury", () => {
    const treasury = Keypair.generate();

    it("initialize_treasury", async () => {
      await program.methods
        .initializeTreasury()
        .accountsPartial({ treasury: treasury.publicKey, owner: authority, systemProgram: SystemProgram.programId })
        .signers([treasury])
        .rpc({ commitment: "confirmed" });

      const state = await program.account.treasury.fetch(treasury.publicKey);
      expect(state.owner.toBase58()).to.equal(authority.toBase58());
      expect(state.totalFees.toNumber()).to.equal(0);
      expect(state.transactionCount.toNumber()).to.equal(0);
    });

    it("collect_fee records the 0.04% fee", async () => {
      await program.methods
        .collectFee(new BN(1_000_000))
        .accountsPartial({ treasury: treasury.publicKey })
        .rpc({ commitment: "confirmed" });

      const state = await program.account.treasury.fetch(treasury.publicKey);
      expect(state.totalFees.toNumber()).to.equal(400);
      expect(state.transactionCount.toNumber()).to.equal(1);
    });
  });
});
