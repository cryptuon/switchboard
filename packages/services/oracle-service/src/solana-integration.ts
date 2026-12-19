/**
 * Solana Program Integration
 *
 * Handles real integration with Switchboard Solana programs
 */

import {
  Connection,
  PublicKey,
  Transaction,
  Keypair,
  TransactionInstruction,
  SendOptions
} from '@solana/web3.js';
import { BN, Program, Provider, web3 } from '@coral-xyz/anchor';
import { ChainStateData } from './connectors/base-connector';
import stateOracleIdl from './idl/state_oracle.json';
import coordinatorIdl from './idl/coordinator.json';
import type { StateOracle } from './idl/state_oracle';
import type { Coordinator } from './idl/coordinator';

// Program IDs declared in packages/programs (declare_id!) and recorded in the IDLs
const STATE_ORACLE_PROGRAM_ID = new PublicKey(stateOracleIdl.address);
const COORDINATOR_PROGRAM_ID = new PublicKey(coordinatorIdl.address);

// sync_state is called with at most this many chains, which keeps the
// transaction well under Solana's 1232-byte limit.
const MAX_CHAINS_PER_SYNC = 10;

export interface SolanaIntegrationConfig {
  connection: Connection;
  payerKeypair: Keypair;
  stateOracleProgramId?: PublicKey;
  coordinatorProgramId?: PublicKey;
}

export class SolanaIntegration {
  private connection: Connection;
  private payerKeypair: Keypair;
  private stateOracleProgramId: PublicKey;
  private coordinatorProgramId: PublicKey;
  private stateOracleProgram: Program<StateOracle>;
  private coordinatorProgram: Program<Coordinator>;
  private coordinationMetrics: {
    totalCoordinations: number;
    averageLatency: number;
    successRate: number;
    lastCoordinationTime: number;
  };

  constructor(config: SolanaIntegrationConfig) {
    this.connection = config.connection;
    this.payerKeypair = config.payerKeypair;
    this.stateOracleProgramId = config.stateOracleProgramId || STATE_ORACLE_PROGRAM_ID;
    this.coordinatorProgramId = config.coordinatorProgramId || COORDINATOR_PROGRAM_ID;

    // The programs are only used to build instructions; signing and sending
    // stay in sendAndConfirm, so a read-only provider is enough.
    const provider: Provider = {
      connection: this.connection,
      publicKey: this.payerKeypair.publicKey
    };
    this.stateOracleProgram = new Program<StateOracle>(
      { ...(stateOracleIdl as StateOracle), address: this.stateOracleProgramId.toBase58() },
      provider
    );
    this.coordinatorProgram = new Program<Coordinator>(
      { ...(coordinatorIdl as Coordinator), address: this.coordinatorProgramId.toBase58() },
      provider
    );

    this.coordinationMetrics = {
      totalCoordinations: 0,
      averageLatency: 0,
      successRate: 100,
      lastCoordinationTime: Date.now()
    };
  }

  /**
   * Store verified state data in Solana State Oracle Program
   */
  async storeVerifiedStates(stateData: ChainStateData[]): Promise<string[]> {
    console.log(`📝 Storing ${stateData.length} verified states in Solana...`);

    const signatures: string[] = [];

    for (const chainState of stateData) {
      try {
        const signature = await this.storeChainState(chainState);
        signatures.push(signature);
        console.log(`✅ Stored state for ${chainState.chainName}: ${signature}`);
      } catch (error) {
        console.error(`❌ Failed to store state for ${chainState.chainName}:`, error);
        throw error;
      }
    }

    console.log(`✅ Successfully stored ${signatures.length} chain states in Solana`);
    return signatures;
  }

  /**
   * Store individual chain state in State Oracle Program
   */
  private async storeChainState(chainState: ChainStateData): Promise<string> {
    const instruction = await this.buildVerifyStateInstruction(chainState);
    return this.sendAndConfirm(instruction, { skipPreflight: false, preflightCommitment: 'confirmed' });
  }

  /**
   * Coordinate state synchronization across multiple chains
   */
  async coordinateStateSynchronization(stateData: ChainStateData[]): Promise<string> {
    console.log(`🔄 Coordinating state synchronization for ${stateData.length} chains...`);

    const syncId = Date.now(); // Use timestamp as sync ID
    const instruction = await this.buildSyncStateInstruction(syncId, stateData);
    const signature = await this.sendAndConfirm(instruction, {
      skipPreflight: false,
      preflightCommitment: 'confirmed'
    });

    console.log(`✅ State synchronization coordinated: ${signature}`);
    return signature;
  }

  /**
   * Build the state_oracle verify_state instruction from the program IDL
   */
  async buildVerifyStateInstruction(chainState: ChainStateData): Promise<TransactionInstruction> {
    return this.stateOracleProgram.methods
      .verifyState(this.toProgramChainState(chainState), chainState.chainId)
      .accountsPartial({
        stateAccount: this.stateAccountAddress(chainState.chainId),
        authority: this.payerKeypair.publicKey
      })
      .instruction();
  }

  /**
   * Build the coordinator sync_state instruction from the program IDL
   */
  async buildSyncStateInstruction(syncId: number, stateData: ChainStateData[]): Promise<TransactionInstruction> {
    const chainStates = stateData.slice(0, MAX_CHAINS_PER_SYNC).map(state => ({
      chainId: state.chainId,
      blockNumber: new BN(state.blockData.blockNumber),
      stateHash: Array.from(this.toFixedBytes(this.blockHashBytes(state.blockData.blockHash), 32))
    }));

    return this.coordinatorProgram.methods
      .syncState({ syncId: new BN(syncId), chainStates })
      .accountsPartial({
        syncAccount: this.syncAccountAddress(syncId),
        authority: this.payerKeypair.publicKey
      })
      .instruction();
  }

  /**
   * Build the state_oracle coordinate_immediate_state instruction from the program IDL
   */
  async buildCoordinateImmediateStateInstruction(stateChange: ChainStateData): Promise<TransactionInstruction> {
    return this.stateOracleProgram.methods
      .coordinateImmediateState(this.toProgramChainState(stateChange))
      .accountsPartial({
        stateAccount: this.stateAccountAddress(stateChange.chainId),
        authority: this.payerKeypair.publicKey
      })
      .instruction();
  }

  /**
   * Get stored state data for a specific chain
   */
  async getStoredChainState(chainId: number): Promise<any | null> {
    try {
      const [stateAccount] = await PublicKey.findProgramAddress(
        [
          Buffer.from('state'),
          new BN(chainId).toArrayLike(Buffer, 'le', 4)
        ],
        this.stateOracleProgramId
      );

      const accountInfo = await this.connection.getAccountInfo(stateAccount);

      if (!accountInfo) {
        console.log(`No stored state found for chain ${chainId}`);
        return null;
      }

      // Parse account data (simplified - would need proper deserialization)
      const data = accountInfo.data;
      console.log(`Retrieved stored state for chain ${chainId}: ${data.length} bytes`);

      return {
        chainId,
        dataLength: data.length,
        lastUpdated: new Date().toISOString()
      };

    } catch (error) {
      console.error(`Failed to get stored state for chain ${chainId}:`, error);
      return null;
    }
  }

  /**
   * Get system status from Solana programs
   */
  async getSystemStatus(): Promise<{
    stateOracleStatus: boolean;
    coordinatorStatus: boolean;
    lastBlockHash: string;
  }> {
    try {
      // Check if programs exist and are operational
      const stateOracleAccount = await this.connection.getAccountInfo(this.stateOracleProgramId);
      const coordinatorAccount = await this.connection.getAccountInfo(this.coordinatorProgramId);

      const latestBlockhash = await this.connection.getLatestBlockhash();

      return {
        stateOracleStatus: stateOracleAccount !== null,
        coordinatorStatus: coordinatorAccount !== null,
        lastBlockHash: latestBlockhash.blockhash
      };
    } catch (error) {
      console.error('Failed to get system status:', error);
      return {
        stateOracleStatus: false,
        coordinatorStatus: false,
        lastBlockHash: ''
      };
    }
  }

  // Helpers

  private stateAccountAddress(chainId: number): PublicKey {
    const [stateAccount] = PublicKey.findProgramAddressSync(
      [Buffer.from('state'), new BN(chainId).toArrayLike(Buffer, 'le', 4)],
      this.stateOracleProgramId
    );
    return stateAccount;
  }

  private syncAccountAddress(syncId: number): PublicKey {
    const [syncAccount] = PublicKey.findProgramAddressSync(
      [Buffer.from('sync'), new BN(syncId).toArrayLike(Buffer, 'le', 8)],
      this.coordinatorProgramId
    );
    return syncAccount;
  }

  /**
   * Map connector data to the program's ChainStateData struct. Transactions
   * are not sent: the service stores block-level state only.
   */
  private toProgramChainState(chainState: ChainStateData) {
    return {
      chainId: chainState.chainId,
      blockNumber: new BN(chainState.blockData.blockNumber),
      blockHash: this.blockHashBytes(chainState.blockData.blockHash),
      timestamp: new BN(chainState.blockData.timestamp),
      transactions: []
    };
  }

  /**
   * Hex block hashes (EVM) become their raw bytes; anything else is sent as UTF-8.
   */
  private blockHashBytes(blockHash: string): Buffer {
    const hex = blockHash.startsWith('0x') ? blockHash.slice(2) : blockHash;
    if (hex.length > 0 && hex.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
    return Buffer.from(blockHash, 'utf8');
  }

  private toFixedBytes(bytes: Buffer, length: number): Buffer {
    const fixed = Buffer.alloc(length);
    bytes.copy(fixed, 0, 0, Math.min(bytes.length, length));
    return fixed;
  }

  /**
   * Sign, send and wait for `confirmed`. Throws if the transaction failed on chain.
   */
  private async sendAndConfirm(instruction: TransactionInstruction, options: SendOptions): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash('confirmed');
    const transaction = new Transaction({
      feePayer: this.payerKeypair.publicKey,
      blockhash,
      lastValidBlockHeight
    }).add(instruction);
    transaction.sign(this.payerKeypair);

    const signature = await this.connection.sendRawTransaction(transaction.serialize(), options);
    const confirmation = await this.connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      'confirmed'
    );

    if (confirmation.value.err) {
      throw new Error(`Transaction ${signature} failed: ${JSON.stringify(confirmation.value.err)}`);
    }

    return signature;
  }

  /**
   * Real-time coordination methods for streaming oracle
   */

  /**
   * Immediate state coordination optimized for sub-400ms latency
   */
  async coordinateImmediateState(stateChange: ChainStateData): Promise<string> {
    const startTime = Date.now();

    try {
      const instruction = await this.buildCoordinateImmediateStateInstruction(stateChange);

      // Preflight is skipped for speed, so wait for confirmation to learn
      // whether the program accepted the update.
      const signature = await this.sendAndConfirm(instruction, {
        skipPreflight: true,
        preflightCommitment: 'processed',
        maxRetries: 3
      });

      const latency = Date.now() - startTime;
      this.updateCoordinationMetrics(latency, true);

      console.log(`⚡ Immediate coordination confirmed in ${latency}ms: ${signature.slice(0, 8)}...`);
      return signature;

    } catch (error) {
      const latency = Date.now() - startTime;
      this.updateCoordinationMetrics(latency, false);

      console.error(`❌ Immediate coordination failed in ${latency}ms:`, error);
      throw error;
    }
  }

  /**
   * Update coordination performance metrics
   */
  private updateCoordinationMetrics(latency: number, success: boolean): void {
    this.coordinationMetrics.totalCoordinations++;
    this.coordinationMetrics.lastCoordinationTime = Date.now();

    // Moving average for latency
    this.coordinationMetrics.averageLatency =
      (this.coordinationMetrics.averageLatency * 0.9) + (latency * 0.1);

    // Moving average for success rate
    const successValue = success ? 100 : 0;
    this.coordinationMetrics.successRate =
      (this.coordinationMetrics.successRate * 0.95) + (successValue * 0.05);
  }

  /**
   * Get real-time coordination metrics
   */
  getCoordinationMetrics(): {
    totalCoordinations: number;
    averageLatency: number;
    successRate: number;
    lastCoordinationTime: number;
    performanceStatus: 'optimal' | 'acceptable' | 'degraded';
  } {
    const performanceStatus =
      this.coordinationMetrics.averageLatency <= 200 ? 'optimal' :
      this.coordinationMetrics.averageLatency <= 400 ? 'acceptable' : 'degraded';

    return {
      ...this.coordinationMetrics,
      performanceStatus
    };
  }

  /**
   * Initialize a connection with automatic keypair generation for testing
   */
  static async createTestConnection(rpcUrl: string): Promise<SolanaIntegration> {
    const connection = new Connection(rpcUrl, 'confirmed');

    // Generate a test keypair (in production, load from secure storage)
    const payerKeypair = Keypair.generate();

    // For testnet, request airdrop
    if (rpcUrl.includes('devnet') || rpcUrl.includes('testnet')) {
      try {
        const airdropSignature = await connection.requestAirdrop(
          payerKeypair.publicKey,
          web3.LAMPORTS_PER_SOL
        );
        await connection.confirmTransaction(airdropSignature);
        console.log(`✅ Airdropped 1 SOL to test account: ${payerKeypair.publicKey.toString()}`);
      } catch (error) {
        console.warn('Failed to airdrop SOL:', error);
      }
    }

    return new SolanaIntegration({
      connection,
      payerKeypair
    });
  }
}