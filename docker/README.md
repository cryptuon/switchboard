# Local services

Use Docker Compose with `--wait-timeout` support and Node 22. From the repository root on a fresh checkout:

```sh
cp .env.example .env  # only if you have no local .env yet
npm run docker:up
sh docker/check-local.sh
npm run docker:down
```

The shared database manager uses Mongoose, so this launcher rejects PostgreSQL.
The local stack uses MongoDB and binds published ports to loopback. Start a local
Solana validator reachable at host.docker.internal:8899 or set LOCAL_SOLANA_RPC_URL
to its local address. A healthy HTTP endpoint alone does not prove RPC connectivity.
The local launcher does not enable external chains, streaming, signing or payments.
In development the sample JWT placeholder is replaced in memory per process.
Set a dedicated JWT_SECRET of at least 32 characters to persist sessions across restarts.
Use disposable data only. This alpha software is unaudited.
