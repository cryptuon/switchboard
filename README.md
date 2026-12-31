<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
    <img src=".github/assets/banner-light.svg" alt="Switchboard: cross-chain state sync with Solana as coordinator" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/cryptuon/switchboard/actions/workflows/ci.yml"><img src="https://github.com/cryptuon/switchboard/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/status-alpha-orange" alt="Status: alpha">
  <img src="https://img.shields.io/badge/token-none-lightgrey" alt="Token: none">
  <a href="https://github.com/cryptuon/switchboard/issues?q=is%3Aopen+label%3A%22good+first+issue%22"><img src="https://img.shields.io/github/issues/cryptuon/switchboard/good%20first%20issue?label=good%20first%20issues" alt="Good first issues"></a>
  <a href="https://github.com/cryptuon/switchboard/discussions"><img src="https://img.shields.io/github/discussions/cryptuon/switchboard" alt="Discussions"></a>
  <img src="https://img.shields.io/badge/Solana-Anchor_0.31.1-9945FF?logo=solana&logoColor=white" alt="Solana, Anchor 0.31.1">
</p>

<p align="center">
  <a href="https://docs.cryptuon.com/switchboard/">Docs</a> ·
  <a href="https://switchboard.cryptuon.com/">Website</a> ·
  <a href="https://github.com/orgs/cryptuon/projects/1">Roadmap board</a> ·
  <a href="https://github.com/cryptuon/switchboard/discussions">Discussions</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/cryptuon/talent">Talent hub</a>
</p>

## What and why

Switchboard is cross-chain state synchronization that uses Solana as a coordination layer. Watchers read state from other chains and report it to Anchor programs on Solana, so a contract, service or agent can integrate with one coordinator instead of a bridge per chain pair. It is for developers exploring multi-chain apps, intent solvers and agents that need to act on several chains at once. Since Alpenglow went live on mainnet-beta on 21 October 2026, Anza states Solana finality of about 150ms ([anza.xyz/alpenglow](https://www.anza.xyz/alpenglow)), which makes Solana a plausible clock for the coordination step.

> **Not the Solana oracle.** This project is unrelated to the Switchboard oracle network on Solana. It is a state-synchronization and coordination layer, not an on-chain price oracle. Whether to rename the project is an open question in [discussion #57](https://github.com/cryptuon/switchboard/discussions/57).

## Status

> **Status: alpha, not audited, not deployed.** APIs, schemas and on-chain layouts will change. The Solana programs do not yet authenticate who writes chain state ([#1](https://github.com/cryptuon/switchboard/issues/1)), and there is no end-to-end latency benchmark ([#3](https://github.com/cryptuon/switchboard/issues/3)). Do not use with real funds.
>
> **Token:** none. This project has no token, and none is planned. The ERC-20 example and template deploy your own test token, and the staking section of the old whitepaper is not implemented.

| | |
|---|---|
| **Works** | Two Anchor programs (`state-oracle`, `coordinator`) built and tested on a local validator in CI; EVM reads through one ethers connector; NEAR, Cosmos (CometBFT), Aptos and Sui read connectors; the SDK, which calls only the endpoints described in the Customer API's OpenAPI spec (`packages/services/customer-api/openapi.yaml`); offline unit tests for the SDK and oracle-service |
| **In progress** | On-chain write authority ([#1](https://github.com/cryptuon/switchboard/issues/1)); latency benchmark ([#3](https://github.com/cryptuon/switchboard/issues/3)); chain registry clean-up ([#4](https://github.com/cryptuon/switchboard/issues/4)); making the `billing` package type-check or merging it into `billing-service` ([#21](https://github.com/cryptuon/switchboard/issues/21), part of [#5](https://github.com/cryptuon/switchboard/issues/5)); API-key lookup ([#8](https://github.com/cryptuon/switchboard/issues/8)) |
| **Planned** | Verification of reported state (light-client, BLS or zk receipts), relayers that write to destination chains, finality policies. See [ROADMAP.md](ROADMAP.md) |

The design target is sub-400ms coordination: Solana's slot time is about 400ms, so a state update can be committed to the coordinator in roughly one slot. That target covers the Solana commit step only, and it has not been measured. End-to-end latency also includes source-chain inclusion or finality and destination-chain inclusion, which for most chains is longer than 400ms. See [#3](https://github.com/cryptuon/switchboard/issues/3).

## How it works

Connectors in the oracle service read source chains. `solana-integration.ts` builds `state-oracle` and `coordinator` instructions from the program IDLs, and the programs store per-chain state and emit events. The SDK talks to the Customer API, which proxies to the Core Engine that runs the oracle service. Dashed nodes are planned, not code.

```mermaid
flowchart LR
  subgraph Sources["Source chains"]
    EVM["EVM chains"]
    NonEVM["Cosmos, NEAR, Aptos, Sui"]
  end

  subgraph Oracle["packages/services/oracle-service"]
    Factory["connector-factory.ts"]
    Conns["connectors/*-connector.ts"]
    Stream["streaming-state-oracle.ts"]
    SolInt["solana-integration.ts"]
  end

  subgraph Solana["Solana: packages/programs"]
    SO["state-oracle: verify_state, coordinate_immediate_state"]
    CO["coordinator: sync_state, register_chain"]
  end

  SDK["packages/sdk"] --> API["customer-api"]
  CLI["packages/demo/cli"] --> SDK
  API --> Core["core-engine"]
  Core --> Stream
  EVM --> Conns
  NonEVM --> Conns
  Factory --> Conns
  Conns --> Stream
  Stream --> SolInt
  SolInt --> SO
  SolInt --> CO

  Auth["Write authority check (planned, #1)"]
  Verify["Light-client / BLS / zk verifiers (planned)"]
  Relay["Relayers to destination chains (planned)"]
  Auth -.-> SO
  Verify -.-> CO
  CO -.-> Relay

  classDef planned stroke-dasharray: 5 5
  class Auth,Verify,Relay planned
```

## Features

| Feature | Status | Link |
|---|---|---|
| Solana coordinator programs (Anchor 0.31.1) storing reported per-chain state and emitting events | ✅ | [packages/programs](packages/programs) |
| EVM reader: one ethers connector for any EVM chain id in the registry (46 EVM entries, some for chains or testnets that have since shut down) | ✅ | [evm-connector.ts](packages/services/oracle-service/src/connectors/evm-connector.ts), [#4](https://github.com/cryptuon/switchboard/issues/4) |
| Non-EVM readers: Cosmos SDK over CometBFT RPC, NEAR JSON-RPC, Aptos fullnode REST, Sui GraphQL RPC | ✅ | [connectors/](packages/services/oracle-service/src/connectors) |
| TypeScript SDK with deploy, track and metrics calls against the API service | ✅ | [packages/sdk](packages/sdk) |
| Storage adapters for MongoDB, PostgreSQL, ClickHouse and DuckDB | 🚧 | [packages/services/shared](packages/services/shared) |
| Auth: JWT issuing and verification, API-key lookup | ✅ | [#8](https://github.com/cryptuon/switchboard/issues/8) |
| Authority check on who may write on-chain state | 🚧 | [#1](https://github.com/cryptuon/switchboard/issues/1) |
| Latency benchmark for the sub-400ms Solana commit target | 🚧 | [#3](https://github.com/cryptuon/switchboard/issues/3) |
| Verification of reported state (light-client, BLS, zk) | 📋 | [ROADMAP.md](ROADMAP.md) |
| Relayers that write to destination chains | 📋 | [ROADMAP.md](ROADMAP.md) |

Services require a `JWT_SECRET` of at least 32 characters at startup. For API-key authentication, send `Authorization: ApiKey <key>`. Save the key when it is issued. Only its public ID and SHA-256 digest are stored for verification. Keys issued before prefix lookup was added must be reissued.

## Quick start

Prerequisites: Node.js 22 (as in CI) and npm. For the programs: Rust 1.97.0, Solana (Agave) CLI 2.1.0 and Anchor 0.31.1, pinned in [`packages/programs/Anchor.toml`](packages/programs/Anchor.toml).

```bash
git clone https://github.com/cryptuon/switchboard.git
cd switchboard

# What CI runs (unit tests are offline; RPC, WebSocket and Solana calls are mocked)
npm ci
npm run lint
npm run typecheck
npm run test:unit

# Anchor programs, on a local test validator only
cd packages/programs && npm ci --ignore-scripts && anchor build
anchor test --provider.cluster localnet   # never plain `anchor test`, which targets devnet
```

<p align="center"><img src=".github/assets/terminal.svg" alt="Terminal session: oracle-service and SDK unit tests passing offline" width="860"></p>

Cross-package imports resolve to each package's `dist/`, so run `npm run build:core` before type-checking or testing one package on its own. See [AGENTS.md](AGENTS.md).

### Running the services (not exercised in CI)

The intended deployment is a two-service architecture: Customer API (port 3000) in front of the Core Engine (port 3001). Both packages type-check, as does `api` ([#69](https://github.com/cryptuon/switchboard/pull/69)); the `billing` package does not yet ([#21](https://github.com/cryptuon/switchboard/issues/21)). The Docker setup below has not been run in CI.

```bash
cp .env.example .env          # edit with your configuration
npm run docker:up             # MongoDB (default)
DATABASE_TYPE=postgresql docker-compose --profile postgres up   # or PostgreSQL

curl http://localhost:3000/health   # Customer API
curl http://localhost:3001/health   # Core Engine
npm run test:integration            # needs the services running
```

Development mode: `npm run dev`, or `npm run dev:customer-api` / `npm run dev:core-engine` for one service. The integration, e2e and performance Jest targets need the services to build first ([#5](https://github.com/cryptuon/switchboard/issues/5)).

## Project layout

```
packages/
  programs/       Anchor workspace: state-oracle/, coordinator/, TypeScript tests in tests/
  sdk/            Switchboard client class and Jest tests
  services/
    oracle-service/   chain connectors, connector registry, Solana integration
    shared/           auth, storage adapters, message bus, metrics, logging
    customer-api/     customer-facing gateway (port 3000)
    core-engine/      oracle, chain operations and billing logic (port 3001)
    ...               api, billing, billing-service, fee-oracle, sync-service; state-oracle-service (older prototype)
  demo/           Next.js dashboard and the demo CLI (demo/cli)
docs/             Markdown docs and the whitepaper
documentation/    MkDocs site for docs.cryptuon.com/switchboard
k8s/, config/     deployment configuration (not exercised in CI)
```

## Contributing

New contributors are welcome, and you do not need blockchain experience for many issues.

- Start with a [good first issue](https://github.com/cryptuon/switchboard/issues?q=is%3Aopen+label%3A%22good+first+issue%22), or pick an [`agent-ready`](https://github.com/cryptuon/switchboard/issues?q=is%3Aopen+label%3Aagent-ready) issue: each names the files involved and lists "Done when" criteria.
- All open work is on the [roadmap board](https://github.com/orgs/cryptuon/projects/1). Comment on an issue to claim it, keep the PR to one issue, and link it with `Fixes #N`.
- Ask questions or propose ideas in [Discussions](https://github.com/cryptuon/switchboard/discussions).
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for the PR flow and [AGENTS.md](AGENTS.md) for commands, layout and conventions.
- Security findings are public issues with the `security` label while the project is pre-launch; see [SECURITY.md](SECURITY.md) for the private option.
- Looking for more Cryptuon work? See the [talent hub](https://github.com/cryptuon/talent).

Cryptuon Research is community-driven, with no company behind it. Mainnet deployments and any token happen only by community consensus; see the [charter](https://github.com/cryptuon/.github/blob/main/CHARTER.md).

## Contributors

Thanks to everyone who has contributed. Pick an issue labelled [`good first issue`](https://github.com/cryptuon/switchboard/issues?q=is%3Aopen+label%3A%22good+first+issue%22)
or browse the [roadmap board](https://github.com/orgs/cryptuon/projects/1) to join them.

[![Contributors](https://contrib.rocks/image?repo=cryptuon/switchboard)](https://github.com/cryptuon/switchboard/graphs/contributors)

See the [org-wide contributors wall](https://github.com/cryptuon/.github/blob/main/CONTRIBUTORS.md).

## Research

The design background is in the whitepaper, written under the project's earlier name ChainSync: [docs/whitepaper/chainsync-whitepaper.pdf](docs/whitepaper/chainsync-whitepaper.pdf). Its SYNC token design has been withdrawn, as the paper's own notice says; operator staking is a design idea and is not implemented.

## Reference

### Supported chains

**EVM (read via the generic ethers connector):** Ethereum, Polygon, Arbitrum, Optimism, BSC, Avalanche, Base, zkSync Era, Linea, Scroll, Celo, Gnosis and others in `packages/services/oracle-service/src/connector-factory.ts`. Reading works with any reachable RPC; nothing is written to these chains yet.

**Coordinator:** Solana (Anchor programs, devnet IDs in `packages/programs/Anchor.toml`).

**Non-EVM:** Cosmos SDK chains (Cosmos Hub, Terra, Celestia) are read over CometBFT RPC, NEAR (mainnet and testnet) over its JSON-RPC, Aptos over the fullnode REST API (`connectors/aptos-connector.ts`), and Sui (mainnet and testnet) over GraphQL RPC (`connectors/sui-connector.ts`).

[Complete list](docs/supported-chains.md) · [Chain-coverage prioritization](ROADMAP.md#cheapest-path-to-production)

### Performance

No benchmark exists yet, so this README makes no latency, throughput, uptime or fee figures. Earlier versions listed "<400ms across 50+ chains", "10,000+ operations/second", "99.9% SLA" and "40% lower fees"; none were measured. The SDK's `performance.test.ts` uses mocked responses with hard-coded latencies.

What can be said: Solana's slot time is about 400ms, and Anza states finality of about 150ms since Alpenglow ([anza.xyz/alpenglow](https://www.anza.xyz/alpenglow)). That bounds the Solana commit step, not the end-to-end path. Measuring it is [#3](https://github.com/cryptuon/switchboard/issues/3).

### Documentation

| Topic | Location |
|-------|----------|
| Full docs | [docs.cryptuon.com/switchboard](https://docs.cryptuon.com/switchboard/) |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Deployment | [docs/deployment/](docs/deployment/) |
| API examples | [docs/examples/](docs/examples/) |
| Development | [docs/development/](docs/development/) |
| Configuration | [.env.example](.env.example) |

### Support

- Bug reports: [GitHub Issues](https://github.com/cryptuon/switchboard/issues)
- Questions: [GitHub Discussions](https://github.com/cryptuon/switchboard/discussions)
- Security: [SECURITY.md](SECURITY.md)
- X: [@cryptuon](https://x.com/cryptuon)

---

## Part of Cryptuon Research

Part of [Cryptuon Research](https://www.cryptuon.com): `switchboard` is one of [20 open-source blockchain-infrastructure projects](https://www.cryptuon.com/projects), blockchain theory shipped as protocols.

**Related projects:** [Tesseract](https://tesseract.cryptuon.com/) · [StreamSync](https://streamsync.cryptuon.com/) · [SolanaVault](https://solanavault.cryptuon.com/)

Docs: [docs.cryptuon.com/switchboard](https://docs.cryptuon.com/switchboard/) · Contact: [contact@cryptuon.com](mailto:contact@cryptuon.com)

Licensed under the [MIT License](LICENSE).
