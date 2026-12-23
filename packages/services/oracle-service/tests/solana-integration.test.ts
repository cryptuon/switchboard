import { createHash } from 'crypto';
import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js';
import { BN, BorshInstructionCoder } from '@coral-xyz/anchor';
import { SolanaIntegration } from '../src/solana-integration';
import { ChainStateData } from '../src/connectors/base-connector';
import stateOracleIdl from '../src/idl/state_oracle.json';
import coordinatorIdl from '../src/idl/coordinator.json';

const STATE_ORACLE_ID = new PublicKey(stateOracleIdl.address);
const COORDINATOR_ID = new PublicKey(coordinatorIdl.address);

// Anchor's instruction discriminator: sha256("global:<name>")[..8]
const anchorDiscriminator = (name: string): Buffer =>
  createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);

const blockHash = '0x' + 'ab'.repeat(32);

const chainState = (caip2: string, blockNumber: number): ChainStateData => ({
  chainId: 1,
  caip2,
  chainName: 'ethereum',
  blockData: {
    blockNumber,
    blockHash,
    timestamp: 1_765_000_000,
    transactionCount: 0
  },
  transactions: [],
  events: [],
  networkHealth: 'healthy',
  lastSyncedBlock: blockNumber
});

// Decode with the IDL coder; fail the test if the data does not decode.
const decode = (idl: unknown, data: Buffer) => {
  const decoded = new BorshInstructionCoder(idl as never).decode(data);
  if (!decoded) {
    throw new Error('instruction data did not decode with the IDL');
  }
  return decoded;
};

// The programs hash the CAIP-2 string themselves; this mirrors their seed.
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();

const statePda = (caip2: string): PublicKey =>
  PublicKey.findProgramAddressSync(
    [Buffer.from('state'), sha256(caip2)],
    STATE_ORACLE_ID
  )[0];

describe('SolanaIntegration instruction encoding', () => {
  const payer = Keypair.generate();
  // Nothing is sent in these tests; the connection is never used.
  const integration = new SolanaIntegration({
    connection: new Connection('http://127.0.0.1:8899'),
    payerKeypair: payer
  });

  it('encodes coordinate_immediate_state with the Anchor discriminator and Borsh layout', async () => {
    const ix = await integration.buildCoordinateImmediateStateInstruction(chainState('eip155:1', 19_000_000));

    expect(ix.programId.equals(STATE_ORACLE_ID)).toBe(true);
    expect(ix.data.subarray(0, 8)).toEqual(anchorDiscriminator('coordinate_immediate_state'));

    // ChainStateData: caip2 String, block_number u64, block_hash Vec<u8>,
    // timestamp i64, transactions Vec<TransactionData>
    const expectedArgs = Buffer.concat([
      new BN(8).toArrayLike(Buffer, 'le', 4),
      Buffer.from('eip155:1'),
      new BN(19_000_000).toArrayLike(Buffer, 'le', 8),
      new BN(32).toArrayLike(Buffer, 'le', 4),
      Buffer.from('ab'.repeat(32), 'hex'),
      new BN(1_765_000_000).toArrayLike(Buffer, 'le', 8),
      new BN(0).toArrayLike(Buffer, 'le', 4)
    ]);
    expect(ix.data.subarray(8)).toEqual(expectedArgs);

    expect(ix.keys.map(k => [k.pubkey.toBase58(), k.isSigner, k.isWritable])).toEqual([
      [statePda('eip155:1').toBase58(), false, true],
      [payer.publicKey.toBase58(), true, true]
    ]);
  });

  it('round-trips coordinate_immediate_state through the IDL coder', async () => {
    const ix = await integration.buildCoordinateImmediateStateInstruction(chainState('eip155:137', 52_000_001));
    const decoded = decode(stateOracleIdl, ix.data);

    expect(decoded.name).toBe('coordinate_immediate_state');
    const data = (decoded.data as { chain_data: Record<string, unknown> }).chain_data;
    expect(data.caip2).toBe('eip155:137');
    expect((data.block_number as BN).toNumber()).toBe(52_000_001);
    expect(Buffer.from(data.block_hash as Buffer).toString('hex')).toBe('ab'.repeat(32));
    expect((data.timestamp as BN).toNumber()).toBe(1_765_000_000);
    expect(data.transactions).toEqual([]);
  });

  it('encodes verify_state with its discriminator and the CAIP-2 id', async () => {
    const ix = await integration.buildVerifyStateInstruction(chainState('cosmos:cosmoshub-4', 40_000_000));

    expect(ix.data.subarray(0, 8)).toEqual(anchorDiscriminator('verify_state'));
    const decoded = decode(stateOracleIdl, ix.data);
    expect(decoded.name).toBe('verify_state');
    expect((decoded.data as { chain_data: { caip2: string } }).chain_data.caip2).toBe('cosmos:cosmoshub-4');
    expect(ix.keys[0].pubkey.equals(statePda('cosmos:cosmoshub-4'))).toBe(true);
    expect(ix.keys[2].pubkey.toBase58()).toBe('11111111111111111111111111111111');
  });

  it('encodes sync_state for the coordinator program', async () => {
    const ix = await integration.buildSyncStateInstruction(42, [
      chainState('eip155:1', 10),
      chainState('sui:mainnet', 20)
    ]);

    expect(ix.programId.equals(COORDINATOR_ID)).toBe(true);
    expect(ix.data.subarray(0, 8)).toEqual(anchorDiscriminator('sync_state'));
    const decoded = decode(coordinatorIdl, ix.data);
    expect(decoded.name).toBe('sync_state');
    const sync = (decoded.data as {
      sync_data: { sync_id: BN; chain_states: { caip2: string; state_hash: number[] }[] };
    }).sync_data;
    expect(sync.sync_id.toNumber()).toBe(42);
    expect(sync.chain_states.map(c => c.caip2)).toEqual(['eip155:1', 'sui:mainnet']);
    expect(Buffer.from(sync.chain_states[0].state_hash).toString('hex')).toBe('ab'.repeat(32));
  });

  it('keeps a full sync_state batch of the longest ids within one transaction', async () => {
    const longest = `abcdefgh:${'x'.repeat(32)}`;
    const ix = await integration.buildSyncStateInstruction(
      42,
      Array.from({ length: 12 }, () => chainState(longest, 10))
    );
    const transaction = new Transaction({
      feePayer: payer.publicKey,
      blockhash: '11111111111111111111111111111111',
      lastValidBlockHeight: 1
    }).add(ix);
    transaction.sign(payer);

    // serialize() throws above 1232 bytes
    expect(transaction.serialize().length).toBeLessThanOrEqual(1232);
  });

  it('refuses a chain id that is not CAIP-2', async () => {
    await expect(integration.buildVerifyStateInstruction(chainState('99990004', 1))).rejects.toThrow(
      'Not a CAIP-2 chain id'
    );
  });
});

describe('SolanaIntegration failure reporting', () => {
  const fakeConnection = (err: unknown) =>
    ({
      getLatestBlockhash: jest.fn().mockResolvedValue({
        blockhash: '11111111111111111111111111111111',
        lastValidBlockHeight: 100
      }),
      sendRawTransaction: jest.fn().mockResolvedValue('sig1111'),
      confirmTransaction: jest.fn().mockResolvedValue({ context: { slot: 1 }, value: { err } })
    } as unknown as Connection);

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('rejects when the immediate coordination transaction fails on chain', async () => {
    const connection = fakeConnection({ InstructionError: [0, { Custom: 6007 }] });
    const integration = new SolanaIntegration({ connection, payerKeypair: Keypair.generate() });

    await expect(integration.coordinateImmediateState(chainState('eip155:1', 5))).rejects.toThrow(/failed/);
    expect(connection.confirmTransaction).toHaveBeenCalledTimes(1);
    expect(integration.getCoordinationMetrics().successRate).toBeLessThan(100);
  });

  it('resolves with the signature once the transaction is confirmed without error', async () => {
    const connection = fakeConnection(null);
    const integration = new SolanaIntegration({ connection, payerKeypair: Keypair.generate() });

    await expect(integration.coordinateImmediateState(chainState('eip155:1', 5))).resolves.toBe('sig1111');
  });
});
