CometBFT RPC responses used by `cosmos-connector.test.ts`.

The shapes follow CometBFT v0.38 (Cosmos Hub `cosmoshub-4`): `/status`, `/block`,
`/block_results` and `/tx`, each wrapped in the JSON-RPC envelope the node returns.
The two transactions are the example transactions from the CometBFT RPC OpenAPI spec,
so their hashes are the SHA-256 of the decoded bytes; addresses and event attributes
are illustrative. `last_commit.signatures` is left empty to keep the files small.
