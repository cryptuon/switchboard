# Switchboard Solana Programs

This directory contains the Solana on-chain programs that power Switchboard's coordination layer.

## Programs

1. **State Oracle Program** - Processes data from the Universal State Oracle
2. **Coordinator Program** - Manages cross-chain state synchronization
3. **Shared Utilities** - Common functions and types used by both programs

## Development

### Prerequisites

- Rust (CI uses 1.97.0)
- Solana (Agave) CLI 4.4.1
- Anchor CLI 1.2.2

The versions are pinned in `[toolchain]` in `Anchor.toml` and in the `programs` job of `.github/workflows/ci.yml`.

### Building

```bash
# Build both programs (state-oracle and coordinator)
anchor build --ignore-keys
```

### Testing

```bash
npm ci --ignore-scripts
# Starts a local test validator with both programs at their declared IDs
anchor test --validator legacy --provider.cluster localnet
```

`[provider] cluster` in `Anchor.toml` is `devnet`, so always pass `--provider.cluster localnet` (or use `npm test`) when testing.

### Deployment

```bash
# Deploy to devnet
anchor deploy --provider.cluster devnet

# Deploy to mainnet
anchor deploy --provider.cluster mainnet
```

## Program Architecture

### State Oracle Program

The State Oracle program is responsible for processing data received from the off-chain Universal State Oracle. It verifies cryptographic proofs and stores verified state data in Solana accounts.

### Coordinator Program

The Coordinator program manages cross-chain state synchronization. It uses the verified state data to ensure consistency across all connected chains.

### Shared Utilities

Contains common functions and types used by both programs, including:
- Account structures
- Error types
- Serialization utilities
- Validation functions

## Security

These programs implement a comprehensive security model:
- Input validation on all instructions
- Proper access control using Solana's account constraints
- Secure account management with proper ownership checks
- Extensive testing to prevent vulnerabilities

## License

MIT