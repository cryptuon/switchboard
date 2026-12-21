# Switchboard 🔗

> **Status: alpha, not audited, not deployed.** APIs, schemas and on-chain layouts will change. The Solana programs do not yet authenticate who writes chain state ([#1](https://github.com/cryptuon/switchboard/issues/1)), and there is no end-to-end latency benchmark ([#3](https://github.com/cryptuon/switchboard/issues/3)). Do not use with real funds.
>
> **Token:** none. This project has no token, and none is planned. The ERC-20 example and template deploy your own test token, and the staking section of the old whitepaper is not implemented.

**Cross-chain state synchronization that uses Solana as a coordination layer.**

Switchboard's goal is to let a contract, service or agent read and write state across many chains through one integration instead of a bridge per route. Today the repo contains: two Anchor programs on Solana that record reported chain state (block number, hash, transactions) per chain; a TypeScript oracle service that reads EVM chains over JSON-RPC/WebSocket with ethers; a TypeScript SDK; and billing/API services at various stages of completion.

The design target is sub-400ms coordination: Solana's slot time is about 400ms, so a state update can be committed to the coordinator in roughly one slot. That target covers the Solana commit step only, and it has not been measured. End-to-end latency also includes source-chain inclusion or finality and destination-chain inclusion, which for most chains is longer than 400ms. See [#3](https://github.com/cryptuon/switchboard/issues/3) and the RFC discussion on what the latency claim should mean.

> **Not the Solana oracle.** Cryptuon Switchboard is a *cross-chain state-synchronization and coordination* product. It is unrelated to, and distinct from, the well-known Solana "Switchboard" oracle network. Switchboard here uses Solana as a coordination clock — it is not an on-chain price oracle.

[![CI](https://github.com/cryptuon/switchboard/actions/workflows/ci.yml/badge.svg)](https://github.com/cryptuon/switchboard/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Solana](https://img.shields.io/badge/Solana-9945FF?style=flat&logo=solana&logoColor=white)]()

**[🌐 Site](https://switchboard.cryptuon.com/) · [📚 Docs](https://docs.cryptuon.com/switchboard/) · [🗺️ Roadmap](ROADMAP.md) · [🔬 Cryptuon Research](https://github.com/cryptuon)**

---

## 🌐 Why

State, liquidity and users are spread across many L1s and L2s, and agents and intent solvers increasingly need to act on several chains at once. Integrating each chain pair separately does not scale. Switchboard explores a different shape: one coordinator on Solana that every supported chain's watcher reports to, so consumers integrate once.

What exists today and what does not:

- **Exists:** Anchor programs that store per-chain state reported by a signer; an EVM reader built on ethers that works with any EVM JSON-RPC endpoint; an SDK client for the API service.
- **Does not exist yet:** authentication of who may write state on-chain (#1), any verification of reported state (no light-client, BLS or zk verifier), relayers that write to destination chains, or working connectors for non-EVM chains (#4).
- **Scope:** a coordination layer plus the services to run it, not a validator network or a token. See the [roadmap](ROADMAP.md).

See **[ROADMAP.md](ROADMAP.md)** for the vision, milestones, and the cheapest path to production.

---

## ✨ Key Features

- **Solana coordinator programs** (Anchor 0.31): `state-oracle` and `coordinator` store reported per-chain state and emit events
- **EVM reader**: one ethers-based connector for any EVM chain ID in the registry (39 EVM entries, some for chains or testnets that have since shut down, #4)
- **Non-EVM connectors**: Cosmos SDK chains are read over CometBFT RPC, NEAR over its JSON-RPC, Aptos over the fullnode REST API and Sui over GraphQL RPC (#18)
- **TypeScript SDK** with deploy, track and metrics calls against the API service
- **Storage adapters** for MongoDB, PostgreSQL, ClickHouse and DuckDB in `services/shared`
- **Auth**: JWT issuing and verification; API-key lookup is not implemented yet (#8)
- **Latency target**: sub-400ms for the Solana commit step; not yet benchmarked (#3)

---

## 🏗️ Architecture

The intended deployment is a **2-service architecture** (Customer API and Core Engine). Neither package builds yet; most service packages have type errors ([#5](https://github.com/cryptuon/switchboard/issues/5)). The packages that build and are tested in CI are `sdk`, `oracle-service`, `billing-service` and `fee-oracle`.

```
┌─────────────────┐    ┌──────────────────┐
│  Customer API   │────│   Core Engine    │
│   (Port 3000)   │    │   (Port 3001)    │
│                 │    │                  │
│ • Authentication│    │ • Oracle Service │
│ • API Gateway   │    │ • Blockchain Ops │
│ • Rate Limiting │    │ • Billing Logic  │
│ • Security      │    │ • Cross-chain    │
│ • Request Proxy │    │   Coordination   │
└─────────────────┘    └──────────────────┘
```

## 🚀 Quick Start

### Prerequisites
- Node.js 22+
- Docker & Docker Compose
- 8GB+ RAM recommended

### 1. Clone & Setup
```bash
git clone https://github.com/cryptuon/switchboard.git
cd switchboard
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your configuration
```

### 3. Start Services

**With MongoDB (default):**
```bash
npm run docker:up
```

**With PostgreSQL:**
```bash
DATABASE_TYPE=postgresql docker-compose --profile postgres up
```

### 4. Verify Deployment
```bash
# Check Customer API
curl http://localhost:3000/health

# Check Core Engine
curl http://localhost:3001/health

# Run integration tests
npm run test:integration
```

---

## 📖 Documentation

Full docs: [docs.cryptuon.com/switchboard/](https://docs.cryptuon.com/switchboard/) · Marketing: [switchboard.cryptuon.com](https://switchboard.cryptuon.com/)

| Topic | Location |
|-------|----------|
| **Architecture** | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| **Deployment** | [docs/deployment/](docs/deployment/) |
| **API Reference** | [docs/examples/](docs/examples/) |
| **Development** | [docs/development/](docs/development/) |
| **Configuration** | [.env.example](.env.example) |

---

## 🛠️ Development

### Build Services
```bash
# Build all services
npm run build

# Build specific services
npm run build:customer-api
npm run build:core-engine
```

### Development Mode
```bash
# Start all services in development mode
npm run dev

# Start specific services
npm run dev:customer-api
npm run dev:core-engine
```

### Testing
```bash
# What CI runs
npm run lint
npm run typecheck
npm run test:unit
```

See [AGENTS.md](AGENTS.md) for details. The integration, e2e and performance Jest targets need the services to build first (#5).

---

## 🌐 Supported Chains

**EVM (read via the generic ethers connector):** Ethereum, Polygon, Arbitrum, Optimism, BSC, Avalanche, Base, zkSync Era, Linea, Scroll, Celo, Gnosis and others in `packages/services/oracle-service/src/connector-factory.ts`. Reading works with any reachable RPC; nothing is written to these chains yet.

**Coordinator:** Solana (Anchor programs, devnet IDs in `packages/programs/Anchor.toml`).

**Non-EVM:** Cosmos SDK chains (Cosmos Hub, Terra, Celestia) are read over CometBFT RPC, NEAR (mainnet and testnet) over its JSON-RPC, Aptos over the fullnode REST API (`connectors/aptos-connector.ts`), and Sui (mainnet and testnet) over GraphQL RPC (`connectors/sui-connector.ts`).

> **Coordination, not oracle feeds.** Solana here is the coordination clock that every destination watches — this is state synchronization, not the Solana price-oracle product of the same name.

[View complete list →](docs/supported-chains.md) · [Chain-coverage prioritization →](ROADMAP.md#cheapest-path-to-production)

---

## 📊 Performance

No benchmark exists yet, so this README makes no latency, throughput, uptime or fee figures. Earlier versions listed "<400ms across 50+ chains", "10,000+ operations/second", "99.9% SLA" and "40% lower fees"; none were measured. The SDK's `performance.test.ts` uses mocked responses with hard-coded latencies.

What can be said: Solana's slot time is about 400ms, and since the Alpenglow consensus upgrade went live on mainnet-beta on 21 October 2026, Anza states finality of about 150ms ([anza.xyz/alpenglow](https://www.anza.xyz/alpenglow)). That bounds the Solana commit step, not the end-to-end path. Measuring it is [#3](https://github.com/cryptuon/switchboard/issues/3).

---

## 🤝 Contributing

Pick an issue from the [roadmap board](https://github.com/orgs/cryptuon/projects/1) or the [`good first issue`](https://github.com/cryptuon/switchboard/labels/good%20first%20issue) label, comment to claim it, and open a PR with `Fixes #N`. See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Security findings are public issues with the `security` label while the project is pre-launch; see [SECURITY.md](SECURITY.md) for the private option.

---

## Contributors

Thanks to everyone who has contributed. Pick an issue labelled [`good first issue`](https://github.com/cryptuon/switchboard/issues?q=is%3Aopen+label%3A%22good+first+issue%22)
or browse the [roadmap board](https://github.com/orgs/cryptuon/projects/1) to join them.

[![Contributors](https://contrib.rocks/image?repo=cryptuon/switchboard)](https://github.com/cryptuon/switchboard/graphs/contributors)

See the [org-wide contributors wall](https://github.com/cryptuon/.github/blob/main/CONTRIBUTORS.md).

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## 🆘 Support

- 📖 **Documentation:** [docs.cryptuon.com/switchboard/](https://docs.cryptuon.com/switchboard/)
- 🌐 **Marketing site:** [switchboard.cryptuon.com](https://switchboard.cryptuon.com/)
- 🐛 **Bug Reports:** [GitHub Issues](https://github.com/cryptuon/switchboard/issues)
- 💬 **Discussions:** [GitHub Discussions](https://github.com/cryptuon/switchboard/discussions)
- 🔐 **Security:** [SECURITY.md](SECURITY.md)
- 𝕏 **X:** [@cryptuon](https://x.com/cryptuon)

---

<p align="center">
  <strong>Built with ❤️ for the multi-chain future</strong>
</p>

---

## Part of Cryptuon Research

`switchboard` is one of [20 open-source blockchain-infrastructure projects](https://www.cryptuon.com/projects) from **[Cryptuon Research](https://www.cryptuon.com)** — blockchain theory, shipped as protocols.

**Related projects:** [Tesseract](https://tesseract.cryptuon.com/) · [StreamSync](https://streamsync.cryptuon.com/) · [SolanaVault](https://solanavault.cryptuon.com/)

Docs: [docs.cryptuon.com/switchboard](https://docs.cryptuon.com/switchboard/) · Contact: [contact@cryptuon.com](mailto:contact@cryptuon.com)