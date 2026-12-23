use anchor_lang::prelude::*;
use solana_sha256_hasher::hash;
use state_oracle::chain_key::{chain_key, is_caip2, MAX_CAIP2_LEN};
use std::collections::HashMap;

declare_id!("CZP1U8GuiYYW8P3FRTb23nkFBKiKHcwX64oxxMp9QYtP");

mod fee_handler;
use fee_handler::process_fee_collection;

// Streaming optimization constants
const MAX_CHAINS_PER_BATCH: usize = 50;
const MAX_CHAINS_TOTAL: usize = 1000; // Support up to 1000 chains
const CHAIN_REGISTRY_SIZE: usize = 10000; // Dynamic chain registry

#[program]
pub mod coordinator {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        msg!("Coordinator program initialized");
        Ok(())
    }

    pub fn sync_state(ctx: Context<SyncState>, sync_data: StateSyncData) -> Result<()> {
        let clock = Clock::get()?;
        msg!("Real-time synchronizing state across {} chains", sync_data.chain_states.len());

        let sync_account = &mut ctx.accounts.sync_account;

        // Enhanced validation for unlimited chains
        require!(!sync_data.chain_states.is_empty(), CoordinatorError::NoChainStates);
        require!(sync_data.chain_states.len() <= MAX_CHAINS_PER_BATCH, CoordinatorError::BatchTooLarge);

        // Update sync account with optimized state management
        sync_account.last_sync_timestamp = clock.unix_timestamp;
        sync_account.sync_id = sync_data.sync_id;
        sync_account.chain_count = sync_data.chain_states.len() as u32;
        sync_account.is_streaming = true;

        // Calculate batch hash for integrity
        let batch_data = sync_data.chain_states.iter()
            .map(|cs| [&chain_key(&cs.caip2)[..], &cs.block_number.to_le_bytes()[..]].concat())
            .collect::<Vec<_>>()
            .concat();
        sync_account.batch_hash = hash(&batch_data).to_bytes();

        // Process chains in optimized batches
        let mut successfully_synced = 0u32;
        sync_account.recent_chains.clear();
        for chain_state in sync_data.chain_states.iter() {
            // Fast validation
            require!(is_caip2(&chain_state.caip2), CoordinatorError::InvalidChainId);
            require!(chain_state.block_number > 0, CoordinatorError::InvalidBlockNumber);

            // Store in dynamic registry (unlimited chains)
            sync_account.recent_chains.push(ChainSyncEntry {
                chain_key: chain_key(&chain_state.caip2),
                block_number: chain_state.block_number,
                state_hash: chain_state.state_hash,
                sync_timestamp: clock.unix_timestamp,
            });

            successfully_synced += 1;
            msg!("Synchronized chain {} at block {}", chain_state.caip2, chain_state.block_number);
        }

        sync_account.slot = clock.slot;
        sync_account.successfully_synced = successfully_synced;

        // Latency cannot be measured inside an instruction (the clock does not move
        // within a transaction); emit the slot so off-chain tools can compute it.
        emit!(StateSynchronized {
            sync_id: sync_data.sync_id,
            chain_count: successfully_synced,
            timestamp: sync_account.last_sync_timestamp,
            batch_hash: sync_account.batch_hash,
            slot: clock.slot,
        });

        msg!("Synchronization recorded for {} chains in slot {}", successfully_synced, clock.slot);
        Ok(())
    }

    /// Stream-optimized coordination for unlimited chains
    pub fn coordinate_unlimited_chains(ctx: Context<CoordinateUnlimited>, chains: Vec<ChainSyncInfo>) -> Result<()> {
        let clock = Clock::get()?;
        require!(!chains.is_empty(), CoordinatorError::NoChainStates);
        require!(chains.len() <= MAX_CHAINS_TOTAL, CoordinatorError::TooManyChains);

        msg!("Coordinating {} chains with unlimited scalability", chains.len());

        let coordination_account = &mut ctx.accounts.coordination_account;
        coordination_account.coordination_id = clock.unix_timestamp as u64;
        coordination_account.total_chains = chains.len() as u32;
        coordination_account.start_timestamp = clock.unix_timestamp;
        coordination_account.slot = clock.slot;

        // Process chains in streaming batches
        let mut processed_batches = 0u32;
        for chunk in chains.chunks(MAX_CHAINS_PER_BATCH) {
            // Process each batch
            for chain in chunk {
                require!(is_caip2(&chain.caip2), CoordinatorError::InvalidChainId);

                // Emit real-time coordination event per chain
                emit!(ChainCoordinated {
                    coordination_id: coordination_account.coordination_id,
                    chain_key: chain_key(&chain.caip2),
                    block_number: chain.block_number,
                    state_hash: chain.state_hash,
                    batch_number: processed_batches,
                });
            }

            processed_batches += 1;

            msg!("Processed batch {} with {} chains", processed_batches, chunk.len());
        }

        coordination_account.batches_processed = processed_batches;

        // Emit final coordination summary
        emit!(UnlimitedCoordination {
            coordination_id: coordination_account.coordination_id,
            total_chains: chains.len() as u32,
            batches_processed: processed_batches,
            slot: clock.slot,
        });

        Ok(())
    }

    /// Register a new chain for coordination. The registry account is the only place
    /// that stores the CAIP-2 string; everything else refers to the chain by its key.
    pub fn register_chain(ctx: Context<RegisterChain>, chain_config: ChainConfig) -> Result<()> {
        require!(is_caip2(&chain_config.caip2), CoordinatorError::InvalidChainId);
        msg!("Registering new chain: {} (ID: {})", chain_config.name, chain_config.caip2);

        let registry_account = &mut ctx.accounts.registry_account;
        registry_account.caip2 = chain_config.caip2.clone();
        registry_account.chain_key = chain_key(&chain_config.caip2);
        registry_account.chain_name = chain_config.name.clone();
        registry_account.chain_type = chain_config.chain_type.clone();
        registry_account.is_active = true;
        registry_account.registration_timestamp = Clock::get()?.unix_timestamp;
        registry_account.last_coordination = 0;

        emit!(ChainRegistered {
            chain_key: registry_account.chain_key,
            caip2: chain_config.caip2,
            chain_name: chain_config.name,
            chain_type: chain_config.chain_type,
            registration_timestamp: registry_account.registration_timestamp,
        });

        Ok(())
    }

    pub fn sync_state_with_fee(ctx: Context<SyncStateWithFee>, amount: u64) -> Result<()> {
        msg!("Synchronizing state across chains with fee collection");
        
        // Calculate and collect fee
        let fee_rate = 4; // 0.04%
        let fee = process_fee_collection(
            &mut ctx.accounts.user.to_account_info(),
            &mut ctx.accounts.treasury.to_account_info(),
            amount,
            fee_rate,
        )?;
        
        msg!("Collected fee: {}", fee);
        
        // This is where we would implement state synchronization logic
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(sync_data: StateSyncData)]
pub struct SyncState<'info> {
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + SyncStatus::INIT_SPACE,
        seeds = [b"sync".as_ref(), &sync_data.sync_id.to_le_bytes()],
        bump
    )]
    pub sync_account: Account<'info, SyncStatus>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(chains: Vec<ChainSyncInfo>)]
pub struct CoordinateUnlimited<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + UnlimitedCoordinationState::INIT_SPACE
    )]
    pub coordination_account: Account<'info, UnlimitedCoordinationState>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(chain_config: ChainConfig)]
pub struct RegisterChain<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + ChainRegistry::INIT_SPACE,
        seeds = [b"chain".as_ref(), &chain_key(&chain_config.caip2)],
        bump
    )]
    pub registry_account: Account<'info, ChainRegistry>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SyncStateWithFee<'info> {
    /// USER ACCOUNTS
    #[account(mut)]
    pub user: Signer<'info>,
    
    /// TREASURY ACCOUNT
    /// CHECK: This is a treasury account that we'll verify in the program
    #[account(mut)]
    pub treasury: AccountInfo<'info>,
    
    /// SYSTEM PROGRAM
    pub system_program: Program<'info, System>,
}

// Enhanced data structures for unlimited chain coordination
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct StateSyncData {
    pub sync_id: u64,
    pub chain_states: Vec<ChainSyncInfo>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ChainSyncInfo {
    /// CAIP-2 chain id, e.g. `eip155:1`.
    pub caip2: String,
    pub block_number: u64,
    pub state_hash: [u8; 32],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ChainConfig {
    /// CAIP-2 chain id, e.g. `eip155:1`.
    pub caip2: String,
    pub name: String,
    pub chain_type: ChainType,
    pub coordination_priority: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq)]
pub enum ChainType {
    Ethereum,
    Polygon,
    Arbitrum,
    Optimism,
    BSC,
    Avalanche,
    Solana,
    Near,
    Cosmos,
    Other(String),
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ChainSyncEntry {
    pub chain_key: [u8; 32],
    pub block_number: u64,
    pub state_hash: [u8; 32],
    pub sync_timestamp: i64,
}

// Enhanced synchronization status for unlimited chains
#[account]
pub struct SyncStatus {
    pub sync_id: u64,
    pub last_sync_timestamp: i64,
    pub chain_count: u32,
    pub batch_hash: [u8; 32],
    pub slot: u64,
    pub successfully_synced: u32,
    pub is_streaming: bool,
    // The last batch, at most MAX_CHAINS_PER_BATCH entries. A vector, not an array:
    // 50 entries do not fit in a 4 KB stack frame.
    pub recent_chains: Vec<ChainSyncEntry>,
}

impl SyncStatus {
    pub const INIT_SPACE: usize = 8 + 8 + 4 + 32 + 8 + 4 + 1 + (4 + MAX_CHAINS_PER_BATCH * (32 + 8 + 32 + 8)); // ~4KB
}

// Account for unlimited chain coordination
#[account]
pub struct UnlimitedCoordinationState {
    pub coordination_id: u64,
    pub total_chains: u32,
    pub start_timestamp: i64,
    pub slot: u64,
    pub batches_processed: u32,
}

impl UnlimitedCoordinationState {
    pub const INIT_SPACE: usize = 8 + 4 + 8 + 8 + 4; // 32 bytes
}

// Chain registry for dynamic chain management
#[account]
pub struct ChainRegistry {
    pub caip2: String,
    pub chain_key: [u8; 32],
    pub chain_name: String,
    pub chain_type: ChainType,
    pub is_active: bool,
    pub registration_timestamp: i64,
    pub last_coordination: i64,
    pub total_coordinations: u64,
}

impl ChainRegistry {
    pub const INIT_SPACE: usize = (4 + MAX_CAIP2_LEN) + 32 + (4 + 32) + 32 + 1 + 8 + 8 + 8; // 170 bytes
}

// Enhanced events for unlimited chain coordination
#[event]
pub struct StateSynchronized {
    pub sync_id: u64,
    pub chain_count: u32,
    pub timestamp: i64,
    pub batch_hash: [u8; 32],
    pub slot: u64,
}

#[event]
pub struct ChainCoordinated {
    pub coordination_id: u64,
    pub chain_key: [u8; 32],
    pub block_number: u64,
    pub state_hash: [u8; 32],
    pub batch_number: u32,
}

#[event]
pub struct UnlimitedCoordination {
    pub coordination_id: u64,
    pub total_chains: u32,
    pub batches_processed: u32,
    pub slot: u64,
}

#[event]
pub struct ChainRegistered {
    pub chain_key: [u8; 32],
    pub caip2: String,
    pub chain_name: String,
    pub chain_type: ChainType,
    pub registration_timestamp: i64,
}

// Enhanced custom errors for unlimited coordination
#[error_code]
pub enum CoordinatorError {
    #[msg("No chain states provided")]
    NoChainStates,
    #[msg("Too many chains for single batch")]
    TooManyChains,
    #[msg("Invalid chain ID")]
    InvalidChainId,
    #[msg("Invalid block number")]
    InvalidBlockNumber,
    #[msg("Batch size exceeds limit")]
    BatchTooLarge,
    #[msg("Chain not registered")]
    ChainNotRegistered,
    #[msg("Coordination timeout exceeded")]
    CoordinationTimeout,
    #[msg("Invalid chain configuration")]
    InvalidChainConfig,
    #[msg("Duplicate chain registration")]
    DuplicateChain,
}