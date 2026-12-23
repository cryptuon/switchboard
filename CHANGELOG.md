# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

No version has been tagged yet. Switchboard is alpha, not audited and not deployed.

### Added

- Two Anchor programs on Solana (`state-oracle`, `coordinator`) that record reported chain state per chain, built and tested in CI.
- A TypeScript oracle service that reads EVM chains over JSON-RPC/WebSocket, plus connectors that read NEAR JSON-RPC, CometBFT RPC (Cosmos), the Aptos fullnode REST API and Sui checkpoints over GraphQL RPC.
- Oracle-service Solana instructions are built from the program IDL.
- A TypeScript SDK and a demo CLI (now an npm workspace).
- Every registry chain has a CAIP-2 id (`ConnectorFactory.getCaip2`), and the `/chains` responses include it; `docs/CHAIN_IDS.md` explains the ids and the on-chain key.

### Changed

- The programs emit the slot instead of an on-chain latency figure, and reject an empty chain list.
- Every registry chain has its own chain id.
- The programs take a CAIP-2 id instead of a `u32` chain id and key their accounts by its SHA-256. Account addresses and layouts, instruction arguments and events change.
- The Cosmos connector checks that a `cosmos-testnet` node serves the network in the registry (`provider`).
- The SYNC token design was withdrawn from the whitepaper; the project has no token.
- README latency and chain-count claims were replaced with the current state.

### Fixed

- The NEAR and Cosmos connectors no longer return random data.
- The EVM connector removes its listeners on unsubscribe and restores them on reconnect.
- The oracle service retries Sui checkpoints with missing event pages.
- The SDK, oracle-service, shared, sync-service, core-engine and customer-api packages type-check, and the unit tests run offline in CI.

[Unreleased]: https://github.com/cryptuon/switchboard/commits/main
