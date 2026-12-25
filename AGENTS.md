# AGENTS.md

Notes for coding agents (and humans) working on Switchboard: cross-chain state synchronization that uses Solana as a coordination layer. This is an npm-workspaces monorepo with Anchor programs (Rust), TypeScript services, an SDK and a Next.js demo. Unrelated to the Switchboard oracle network on Solana.

## Commands

These match `.github/workflows/ci.yml` (Node 22).

```sh
npm ci                 # install; workspaces link packages/*
npm run lint           # ESLint in every package with a lint script (lerna run lint)
npm run typecheck      # builds oracle-service and services-shared, then tsc --noEmit for sdk, billing-service, fee-oracle, shared, sync-service, core-engine, customer-api, api, and the demo CLI
npm run test:unit      # builds oracle-service and services-shared, then Jest for sdk and oracle-service

# One package
npm test -w @switchboard/sdk
npx tsc --noEmit -p packages/services/billing-service

# Anchor programs (CI job "Anchor Programs"; toolchain below)
cd packages/programs && npm ci --ignore-scripts && anchor build --ignore-keys
anchor test --validator legacy --provider.cluster localnet   # local test validator only; never plain `anchor test`, which targets devnet
```

Cross-package imports resolve to each package's `dist/`, so build `oracle-service` and `services-shared` (`npm run build:core`) before type-checking or testing packages that import them.

## Layout

- `packages/programs/`: Anchor workspace. `state-oracle/` (per-chain state accounts, `verify_state`, `coordinate_immediate_state`, batch coordination, treasury, and `chain_key.rs`, which both programs use to hash CAIP-2 ids), `coordinator/` (`sync_state`, `coordinate_unlimited_chains`, `register_chain`). TypeScript tests in `tests/`, at least one per instruction.
- `packages/sdk/`: `Switchboard` client class (`src/index.ts`) and Jest tests.
- `packages/services/oracle-service/`: `connector-factory.ts` (chain registry; ids are explained in `docs/CHAIN_IDS.md`), `connectors/evm-connector.ts` (ethers), `connectors/cosmos-connector.ts` (CometBFT RPC over `fetch`), `connectors/near-connector.ts` (NEAR JSON-RPC over `fetch`), `connectors/aptos-connector.ts` (Aptos REST), `connectors/sui-connector.ts` (Sui GraphQL RPC over `fetch`), `streaming-state-oracle.ts`, `solana-integration.ts`, `performance-monitor.ts`.
- `packages/services/shared/`: auth (JWT, API keys), storage adapters, message bus, service registry, metrics, logging.
- `packages/services/{api,billing,billing-service,core-engine,customer-api,fee-oracle,sync-service}/`: services. `billing` does not type-check yet ([#21](https://github.com/cryptuon/switchboard/issues/21)); the others do.
- `packages/services/state-oracle-service/`: older prototype with an SPV verifier; not a workspace package.
- `packages/demo/`: Next.js dashboard and a CLI (`demo/cli`).
- `docs/`: Markdown docs and the whitepaper. `documentation/`: the mkdocs site for docs.cryptuon.com/switchboard.
- `k8s/`, `config/`, `docker-compose.yml`, `Dockerfile`: deployment configuration (not exercised in CI).

## Conventions

- TypeScript is linted with ESLint 8 using `.eslintrc.json` at the root. Unused function arguments must start with `_`.
- `@solana/web3.js` pulls in an ESM-only `uuid`; Jest configs map `uuid` to the hoisted CommonJS copy. Keep that mapping in any new package that imports web3.js.
- Unit tests must not make network calls. Mock `fetch`, ethers providers and the Solana `Connection`.
- Anchor programs: every instruction that writes shared state needs an explicit authority check. `Clock` values are constant within one transaction and have one-second resolution, so they cannot measure latency inside an instruction.
- Keep GitHub Actions pinned by commit SHA, as in `ci.yml`.
- Anchor toolchain: Anchor 1.2.2, Solana (Agave) CLI 4.4.1 (platform-tools v1.57, which builds with Cargo 1.95) and Rust 1.97.0 for the host. The versions are pinned in `[toolchain]` in `packages/programs/Anchor.toml` and in the `programs` job of `ci.yml`; change them together. `packages/programs/Cargo.lock` is committed and pinned to crates that Cargo 1.95 can build. After changing dependencies, run `anchor build --ignore-keys`.

## Do not touch

- Latency, throughput, uptime and chain-count claims in `README.md`, `ROADMAP.md`, `docs/` and `documentation/`. Do not add numbers without a reproducible benchmark in the repo.
- Program IDs in `Anchor.toml` and `declare_id!`, and anything that deploys. Never deploy to mainnet or use a funded keypair.
- `package-lock.json` and `packages/programs/Cargo.lock` beyond what your change needs.
- `.env.production` and `.env.development` values (they are placeholders; never put real secrets in the repo).

## Picking work

- Look for issues labelled [`agent-ready`](https://github.com/cryptuon/switchboard/issues?q=is%3Aissue+is%3Aopen+label%3Aagent-ready): they name the files involved and list "Done when" criteria.
- All open work is on the roadmap board: https://github.com/orgs/cryptuon/projects/1
- Comment on the issue to claim it, keep the PR to one issue, and link it with `Fixes #N`.
- See `CONTRIBUTING.md` for the PR flow and `SECURITY.md` for reporting vulnerabilities (public issues with the `security` label by default; private reporting when a finding must stay private).
