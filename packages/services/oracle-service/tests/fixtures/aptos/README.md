# Aptos REST fixtures

Responses shaped after the Aptos fullnode REST API spec (`api/doc/spec.yaml` in
aptos-labs/aptos-core). They are hand-written, not captured from a node: hashes and
addresses are placeholders, and each file keeps only the fields the spec marks as
required plus the ones `AptosConnector` reads.

| File | Endpoint |
|---|---|
| `ledger-info.json` | `GET /v1` (mainnet, `chain_id` 1, height 1000) |
| `block-1000.json` | `GET /v1/blocks/by_height/1000?with_transactions=true`; the inline list stops at version 5002 of 5000–5004, as a node does when the block is larger than its page size |
| `transactions-5003-2.json` | `GET /v1/transactions?start=5003&limit=2`, the rest of block 1000 |
| `block-1000-header.json` | `GET /v1/blocks/by_version/5001` (no transactions) |
| `transaction-user.json` | `GET /v1/transactions/by_hash/0xaaaa…`, a committed `0x1::aptos_account::transfer` |
| `transaction-pending.json` | `GET /v1/transactions/by_hash/0x3333…`, still in the mempool |
| `error-transaction-not-found.json` | 404 body for an unknown hash |

Block 1000 holds a block metadata transaction (proposer `0x7a7a…`), a successful APT
transfer (5001), a failed call to a third-party module (5002), a fungible-asset
transfer (5003) and a state checkpoint (5004), so three of its five transactions are
user transactions.
