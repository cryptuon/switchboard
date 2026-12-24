// Local Compose only. The workspace index modules export classes without starting them.
const { randomBytes } = require('node:crypto')
const env = process.env
const name = process.argv[2]
if (!['core-engine', 'customer-api'].includes(name)) throw new Error('Unknown service')

if (env.DATABASE_TYPE !== 'mongodb') {
  throw new Error('The local service launcher requires DATABASE_TYPE=mongodb')
}

// Never use the sample signing secret. A local restart invalidates demo sessions.
if (!env.JWT_SECRET || env.JWT_SECRET === 'your-secure-jwt-secret-here') {
  if (env.NODE_ENV !== 'development') throw new Error('Set JWT_SECRET outside development')
  env.JWT_SECRET = randomBytes(32).toString('hex')
}

const base = {
  name: name.replace('-', '_'),
  version: require('./packages/services/' + name + '/package.json').version,
  port: Number(env.PORT),
  database: { type: 'mongodb', url: env.MONGODB_URL },
}

async function main() {
  if (name === 'core-engine') {
    const { CoreEngineService } = require('./packages/services/core-engine/dist')
    await new CoreEngineService({
      ...base,
      solanaRpcUrl: env.SOLANA_RPC_URL,
      chains: {},
      streamingEnabled: false,
      batchProcessingSize: Number(env.BATCH_PROCESSING_SIZE),
      coordinationLatencyTarget: Number(env.COORDINATION_LATENCY_TARGET),
    }).start()
  } else {
    const { CustomerApiService } = require('./packages/services/customer-api/dist')
    await new CustomerApiService({
      ...base,
      coreEngineUrl: env.CORE_ENGINE_URL,
      corsOrigins: env.CORS_ORIGINS.split(','),
      jwtSecret: env.JWT_SECRET,
    }).start()
  }
}

main().catch(error => {
  console.error('Unable to start', name, error.name, error.code)
  process.exit(1)
})
