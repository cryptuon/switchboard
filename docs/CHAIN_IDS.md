# Chain identifiers

How Switchboard names the chains it reads, off-chain and on-chain. This is the design note for [#51](https://github.com/cryptuon/switchboard/issues/51).

In short: every chain has a CAIP-2 id such as `eip155:1`, and the Solana programs key their accounts by the SHA-256 of that string.

## Why not a number

Chains used to be identified by a `u32`. That has two problems:

- Real EVM chain ids can exceed 32 bits. Palm, for example, is `11297108109`.
- Chains outside the EVM have no number, so the registry invented some (`99990004` for Sui). Nobody outside this repository can interpret them.

## Off-chain: CAIP-2 strings

Every entry in `packages/services/oracle-service/src/connector-factory.ts` has a `caip2` field with the chain's [CAIP-2](https://chainagnostic.org/CAIPs/caip-2) id, read with `ConnectorFactory.getCaip2(name)`. A CAIP-2 id is `namespace:reference`, is case-sensitive and has at most 41 characters.

The `/chains` responses of the API and the core engine, and `ChainInfo` in the SDK, carry the same `caip2` value next to the numeric `chainId`. The number stays for EVM RPC checks and existing API clients. It is not sent to the programs, and for chains outside the EVM it means nothing outside this repository.

| Chains | Namespace | Reference | Example |
|---|---|---|---|
| EVM | [`eip155`](https://namespaces.chainagnostic.org/eip155/caip2) | EIP-155 chain id, decimal, no leading zeros | `eip155:1` |
| Cosmos SDK | [`cosmos`](https://namespaces.chainagnostic.org/cosmos/caip2) | `chain_id` from the node's `/status` | `cosmos:cosmoshub-4` |
| Sui | [`sui`](https://namespaces.chainagnostic.org/sui/caip2) | network name | `sui:mainnet` |
| Aptos | [`aptos`](https://namespaces.chainagnostic.org/aptos/caip2) | numeric `chain_id` | `aptos:1` |
| Starknet | [`starknet`](https://namespaces.chainagnostic.org/starknet/caip2) | chain id string | `starknet:SN_MAIN` |
| Flow | [`flow`](https://namespaces.chainagnostic.org/flow/caip2) | network name | `flow:mainnet` |
| NEAR | none registered | see below | `x-local:near-mainnet` |

Two things to know when you add or change an entry:

- **A different string is a different chain.** `eip155:1` and `eip155:01` both match the CAIP-2 grammar, but they are different ids. Write the form the namespace defines.
- **Restarts differ by ecosystem.** A restarted Cosmos chain can get a new `chain_id`, and with it a new CAIP-2 id. `sui:testnet` keeps its id when that network is reset. `cosmos-testnet` is `cosmos:provider`, the Cosmos Hub testnet that [cosmos/chain-registry](https://github.com/cosmos/chain-registry) listed as live in December 2026. The connector refuses a node that reports another network, so if the project moves to another testnet, change the id with it.

### NEAR: a project-local id

NEAR has no namespace in [ChainAgnostic/namespaces](https://github.com/ChainAgnostic/namespaces) (checked on 23 December 2026, commit `30e7faf`). Its entries are `x-local:near-mainnet` and `x-local:near-testnet`.

`x-local` is not a registered namespace either. It is valid CAIP-2 syntax, so the same code handles it, and it marks the id as one that only this project defines. `near:mainnet` would look like a registered id while the final form is unknown. Don't send an `x-local` id to other systems; `isLocalCaip2()` in `caip2.ts` recognises them.

### Migrating NEAR later

When a NEAR namespace is registered:

1. Change the `caip2` value of `near` and `near-testnet` in the registry.
2. Remove them from the "project-local" test in `tests/connector-factory.test.ts` and update the table above.
3. The new string gives a new on-chain key, so NEAR gets new accounts. Register the new id with `register_chain` and let the oracle service write state under it. The accounts under the old key stay readable but are no longer updated, so readers have to switch to the new key.

The same steps apply to any chain whose CAIP-2 id changes.

## On-chain: SHA-256 of the CAIP-2 string

The programs identify a chain by its **chain key**: the SHA-256 of the CAIP-2 string's bytes. The code is in `packages/programs/state-oracle/src/chain_key.rs`, and both programs use it. `chainKey()` in `packages/services/oracle-service/src/caip2.ts` gives the same bytes, for deriving account addresses.

- **Why a hash:** a PDA seed can have at most 32 bytes. A CAIP-2 id can have 41, and an ERC-7930 chain reference has a variable length. The hash always has 32 bytes, so it fits a seed and keeps account sizes constant.
- **Who computes it:** the program. Instructions take the CAIP-2 string, check its syntax and hash it. A client never supplies the hash, so a key always comes from a well-formed id.
- **Where the string lives:** a hash cannot be reversed, so `register_chain` stores the string once, in the chain's registry account. Other accounts and events carry only the key.
- **PDA seeds:** `["chain", key]` for the coordinator's registry account and `["state", key]` for the state oracle's account, instead of the `u32` in little-endian form. An Anchor IDL cannot describe a hashed seed, so clients derive these addresses themselves, as `solana-integration.ts` does.

The chain key says which chain a record is about. It does not say who may write the record; that is [#1](https://github.com/cryptuon/switchboard/issues/1).

This replaced the `u32` seeds and changed the account layouts, so the programs cannot read accounts created before the change. The programs were not deployed at that point, so there is no migration for them.

## ERC-7930 at the EVM boundary

[ERC-7930](https://github.com/ethereum/ERCs/blob/master/ERCS/erc-7930.md) is a binary format for a chain and an address, meant for EVM contracts. Nothing in this repository needs it yet. When coordinator state is delivered to EVM contracts ([#55](https://github.com/cryptuon/switchboard/issues/55)), the delivery code can build it from the CAIP-2 string at that point. It is not stored on Solana.
