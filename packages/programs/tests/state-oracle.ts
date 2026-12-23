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

  // The program computes this key itself; the test derives it independently.
  const chainKey = (caip2: string): Uint8Array =>
    Uint8Array.from(createHash("sha256").update(caip2, "utf8").digest());

  const statePda = (caip2: string): PublicKey =>
    PublicKey.findProgramAddressSync(
      [anchor.utils.bytes.utf8.encode("state"), chainKey(caip2)],
      program.programId
    )[0];

  const chainData = (caip2: string, blockNumber: number) => ({
    caip2,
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
    const caip2 = "eip155:1";

    it("stores the chain state in the state PDA", async () => {
      const data = chainData(caip2, 100);
      const signature = await program.methods
        .verifyState(data)
        .accountsPartial({ stateAccount: statePda(caip2), authority, systemProgram: SystemProgram.programId })
        .rpc({ commitment: "confirmed" });

      const state = await program.account.chainState.fetch(statePda(caip2));
      expect(state.chainKey).to.deep.equal(Array.from(chainKey(caip2)));
      expect(state.blockNumber.toNumber()).to.equal(100);
      expect(Buffer.from(state.blockHash).equals(data.blockHash)).to.equal(true);
      expect(state.timestamp.toNumber()).to.equal(data.timestamp.toNumber());
      const digest = createHash("sha256")
        .update(chainKey(caip2))
        .update(data.blockNumber.toBuffer("le", 8))
        .update(data.timestamp.toBuffer("le", 8))
        .update(data.blockHash)
        .digest();
      expect(state.verificationHash).to.deep.equal(Array.from(digest));
      expect(state.transactionCount).to.equal(1);
      expect(state.isStreaming).to.equal(true);

      const events = await eventsOf(signature);
      const verified = events.find((e) => e.name === "stateVerified");
      expect(verified?.data.chainKey).to.deep.equal(Array.from(chainKey(caip2)));
      const names = events.map((e) => e.name);
      expect(names).to.include("stateVerified");
      expect(names).to.include("transactionProcessed");

      const slot = await expectSlotOnly(signature, "stateVerified");
      expect(state.lastUpdatedSlot.toNumber()).to.equal(slot);
    });

    it("rejects block number 0", async () => {
      await expectError(
        program.methods
          .verifyState(chainData("eip155:10", 0))
          .accountsPartial({ stateAccount: statePda("eip155:10"), authority, systemProgram: SystemProgram.programId })
          .rpc(),
        "InvalidBlockNumber"
      );
    });

    it("rejects an empty block hash", async () => {
      const data = { ...chainData("eip155:137", 5), blockHash: Buffer.alloc(0) };
      await expectError(
        program.methods
          .verifyState(data)
          .accountsPartial({ stateAccount: statePda("eip155:137"), authority, systemProgram: SystemProgram.programId })
          .rpc(),
        "InvalidBlockHash"
      );
    });
  });

  it("verify_state rejects a chain id that is not CAIP-2", async () => {
    await expectError(
      program.methods
        .verifyState(chainData("99990004", 5))
        .accountsPartial({ stateAccount: statePda("99990004"), authority, systemProgram: SystemProgram.programId })
        .rpc(),
      "InvalidChainId"
    );
  });

  it("verify_state rejects the state account of another chain", async () => {
    await expectError(
      program.methods
        .verifyState(chainData("sui:mainnet", 5))
        .accountsPartial({ stateAccount: statePda("sui:testnet"), authority, systemProgram: SystemProgram.programId })
        .rpc(),
      "ConstraintSeeds"
    );
  });

  describe("coordinate_immediate_state", () => {
    const caip2 = "eip155:1";

    it("advances the block number of an existing chain state", async () => {
      const signature = await program.methods
        .coordinateImmediateState(chainData(caip2, 101))
        .accountsPartial({ stateAccount: statePda(caip2), authority })
        .rpc({ commitment: "confirmed" });

      const state = await program.account.chainState.fetch(statePda(caip2));
      expect(state.blockNumber.toNumber()).to.equal(101);

      const slot = await expectSlotOnly(signature, "immediateCoordination");
      expect(state.lastUpdatedSlot.toNumber()).to.equal(slot);
    });

    it("rejects a block number that does not increase", async () => {
      await expectError(
        program.methods
          .coordinateImmediateState(chainData(caip2, 101))
          .accountsPartial({ stateAccount: statePda(caip2), authority })
          .rpc(),
        "StaleBlockNumber"
      );
    });
  });

  it("coordinate_batch_states", async () => {
    const batch = Keypair.generate();
    const ids = ["eip155:56", "aptos:1", "x-local:near-mainnet"];
    const data = ids.map((caip2, i) => chainData(caip2, i + 1)).map((d) => ({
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
    expect(state.chainKeys).to.deep.equal(ids.map((id) => Array.from(chainKey(id))));
    expect(state.blockNumbers.map((n) => n.toNumber())).to.deep.equal([1, 2, 3]);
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
