# Sui GraphQL fixtures

Response bodies shaped after the Sui GraphQL RPC schema
(`crates/sui-indexer-alt-graphql/schema.graphql` in MystenLabs/sui). They are
hand-written, not captured from a service: digests and addresses are placeholders,
and each file keeps only the fields `SuiConnector` asks for. The chain identifier in
`chain.json` is the real mainnet one (`MAINNET_CHAIN_IDENTIFIER_BASE58` in
`crates/sui-types/src/digests.rs`).

| File | Query |
|---|---|
| `chain.json` | `chainIdentifier` and the latest checkpoint (mainnet, 2000) |
| `latest.json` | the latest checkpoint's sequence number and timestamp |
| `header-2000.json` | checkpoint 2000 and the `networkTotalTransactions` of checkpoint 1999 |
| `header-0.json` | the genesis checkpoint (no previous checkpoint) |
| `checkpoint-2000-transactions.json` | first page of checkpoint 2000's transactions |
| `checkpoint-2000-transactions-after-tx-2.json` | second page, after cursor `tx-2` |
| `events-swap-after-ev-1.json` | second page of the swap transaction's events |
| `transaction-user.json` | `transaction(digest: "AAAA…")`, a SUI transfer |
| `transaction-pending.json` | a transaction whose effects have no checkpoint yet |
| `transaction-not-found.json` | `transaction` is `null` for an unknown digest |
| `error-request-timeout.json` | a GraphQL `errors` response |

Checkpoint 2000 holds four transactions (5000 before it, 5004 after): a consensus
commit prologue (system), a SUI transfer from `0xa1a1…` to `0xb0b0…`, a failed call
by `0xc4c4…`, and a swap by `0xc4c4…` against pool `0x9f9f…` of package `0xde42`
whose two events span two pages. Three of the four are programmable transactions.
