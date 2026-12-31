# Supported Networks and Chains

The tables below list the source networks registered in the oracle service's [ConnectorFactory](../packages/services/oracle-service/src/connector-factory.ts). Use the registry keys shown in backticks. Solana is the coordination layer. Chains without a connector, including Starknet and Flow, are rejected.

## Network Categories

### 🌐 Ethereum Virtual Machine (EVM) Chains

| Chain | Chain ID | Network Type | Status |
|-------|----------|--------------|--------|
| **Ethereum** (`ethereum`) | 1 | Layer 1 | ✅ Fully Supported |
| **Polygon** (`polygon`) | 137 | Layer 2/Sidechain | ✅ Fully Supported |
| **Arbitrum** (`arbitrum`) | 42161 | Layer 2 Rollup | ✅ Fully Supported |
| **Optimism** (`optimism`) | 10 | Layer 2 Rollup | ✅ Fully Supported |
| **BNB Smart Chain** (`bsc`) | 56 | Layer 1 | ✅ Fully Supported |
| **Avalanche C-Chain** (`avalanche`) | 43114 | Layer 1 | ✅ Fully Supported |

### ⚡ Layer 2 Solutions

| Chain | Chain ID | Base Layer | Status |
|-------|----------|------------|--------|
| **Base** (`base`) | 8453 | Ethereum | ✅ Fully Supported |
| **zkSync Era** (`zksync`) | 324 | Ethereum | ✅ Fully Supported |
| **Linea** (`linea`) | 59144 | Ethereum | ✅ Fully Supported |
| **Mantle** (`mantle`) | 5000 | Ethereum | ✅ Fully Supported |
| **Scroll** (`scroll`) | 534352 | Ethereum | ✅ Fully Supported |

### 🚀 Alternative Layer 1 Blockchains

| Chain | Chain ID* | Consensus | Status |
|-------|-----------|-----------|--------|
| **NEAR Protocol** (`near`) | 99990001 | Nightshade | ✅ Fully Supported |
| **Cosmos Hub** (`cosmos`) | 99990002 | Tendermint | ✅ Fully Supported |
| **Sui** (`sui`) | 99990004 | Narwhal/Bullshark | ✅ Fully Supported |
| **Aptos** (`aptos`) | 99990005 | AptosBFT | ✅ Fully Supported |

*_Custom chain IDs used for non-EVM chains. Every chain also has a CAIP-2 id (a project-local one for NEAR); see [Chain identifiers](CHAIN_IDS.md)._

### 🌟 Emerging Networks

| Chain | Chain ID | Focus Area | Status |
|-------|----------|------------|--------|
| **Celestia** (`celestia`) | 99990006 | Data Availability | ✅ Fully Supported |

### 🌍 Additional Popular Networks

| Chain | Chain ID | Ecosystem | Status |
|-------|----------|-----------|--------|
| **Celo** (`celo`) | 42220 | Mobile-first | ✅ Fully Supported |
| **Gnosis Chain** (`gnosis`) | 100 | Community-driven | ✅ Fully Supported |
| **Moonbeam** (`moonbeam`) | 1284 | Polkadot Parachain | ✅ Fully Supported |
| **Cronos** (`cronos`) | 25 | Crypto.com | ✅ Fully Supported |
| **Aurora** (`aurora`) | 1313161554 | NEAR Ecosystem | ✅ Fully Supported |
| **Kava** (`kava`) | 2222 | Cosmos DeFi | ✅ Fully Supported |
| **Kaia** (`kaia`) | 8217 | Formerly Klaytn | ✅ Fully Supported |
| **Oasis Emerald** (`oasis`) | 42262 | Privacy | ✅ Fully Supported |
| **Telos** (`telos`) | 40 | High Performance | ✅ Fully Supported |
| **Fuse** (`fuse`) | 122 | Payments | ✅ Fully Supported |
| **Moonriver** (`moonriver`) | 1285 | Kusama Parachain | ✅ Fully Supported |
| **Metis Andromeda** (`metis`) | 1088 | Layer 2 | ✅ Fully Supported |
| **Boba Network** (`boba`) | 288 | Layer 2 | ✅ Fully Supported |
| **Syscoin NEVM** (`syscoin`) | 57 | Bitcoin Merge-mined | ✅ Fully Supported |
| **Elastos Smart Chain** (`elastos`) | 20 | Web3 OS | ✅ Fully Supported |
| **IoTeX** (`iotex`) | 4689 | IoT Platform | ✅ Fully Supported |

### 🧪 Testnet Networks

| Chain | Chain ID | Purpose | Status |
|-------|----------|---------|--------|
| **Sepolia** (`sepolia`) | 11155111 | Ethereum Testnet | ✅ Fully Supported |
| **Fuji** (`fuji`) | 43113 | Avalanche Testnet | ✅ Fully Supported |
| **BNB Smart Chain Testnet** (`bsc-testnet`) | 97 | EVM | ✅ Fully Supported |
| **NEAR Testnet** (`near-testnet`) | 99991001 | NEAR JSON-RPC | ✅ Fully Supported |
| **Cosmos Testnet** (`cosmos-testnet`) | 99991002 | CometBFT RPC | ✅ Fully Supported |
| **Sui Testnet** (`sui-testnet`) | 99991004 | Sui GraphQL RPC | ✅ Fully Supported |
| **Aptos Testnet** (`aptos-testnet`) | 99991005 | Aptos REST | ✅ Fully Supported |

The factory also accepts `avalanche-fuji` for `fuji` and `klaytn` for `kaia`. Non-EVM IDs are internal to Switchboard.

## Usage Examples

### Initialize with Multiple Networks

```bash
# Initialize with popular Layer 1s
switchboard init --chains ethereum,polygon,bsc,avalanche

# Initialize with Layer 2 solutions
switchboard init --chains base,arbitrum,optimism,zksync

# Initialize with alternative Layer 1s
switchboard init --chains near,cosmos,sui,aptos

# Initialize with emerging networks
switchboard init --chains celestia,celo,gnosis
```

### Deploy Across Network Categories

```bash
# Deploy to major EVM chains
switchboard deploy --chains ethereum,polygon,arbitrum,optimism,bsc,avalanche

# Deploy to Layer 2 ecosystem
switchboard deploy --chains base,zksync,linea,mantle,scroll

# Deploy to alternative platforms
switchboard deploy --chains near,cosmos,sui,aptos
```

### Configure RPC URLs

```bash
# Set Ethereum RPC
switchboard config set rpcs.ethereum https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY

# Set Layer 2 RPCs
switchboard config set rpcs.base https://base-mainnet.g.alchemy.com/v2/YOUR_KEY
switchboard config set rpcs.arbitrum https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY

# Set Alternative Layer 1 RPCs
switchboard config set rpcs.near https://rpc.mainnet.near.org
switchboard config set rpcs.sui https://graphql.mainnet.sui.io/graphql
```

## Network-Specific Considerations

### EVM Compatibility
- **Full EVM**: Ethereum, Polygon, Arbitrum, Optimism, BSC, Avalanche
- **EVM-Compatible**: Most Layer 2s and sidechains
- **Custom VM**: NEAR (JSON-RPC), Cosmos Hub and Celestia (CometBFT RPC), Sui (GraphQL RPC), Aptos (REST)

### Gas and Fee Structures

| Network Type | Typical Gas Cost | Fee Token |
|--------------|------------------|-----------|
| **Ethereum Mainnet** | High | ETH |
| **Layer 2 Rollups** | Low-Medium | ETH |
| **Alternative L1s** | Variable | Native Token |
| **Sidechains** | Low | Native/Bridged Token |

### Block Times and Finality

| Network Type | Block Time | Finality |
|--------------|------------|----------|
| **Ethereum** | ~12s | 12-32 blocks |
| **Layer 2 Rollups** | ~2s | L1 finality |
| **BSC** | ~3s | 15 blocks |
| **Alternative L1s** | 1-6s | Variable |

## Environment Configuration

### Mainnet Configuration
```env
# Major EVM Chains
ETHEREUM_RPC_URL=https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY
POLYGON_RPC_URL=https://polygon-mainnet.g.alchemy.com/v2/YOUR_KEY
ARBITRUM_RPC_URL=https://arb-mainnet.g.alchemy.com/v2/YOUR_KEY
BSC_RPC_URL=https://bsc-dataseed.binance.org/

# Layer 2 Solutions
BASE_RPC_URL=https://base-mainnet.g.alchemy.com/v2/YOUR_KEY
ZKSYNC_RPC_URL=https://mainnet.era.zksync.io
OPTIMISM_RPC_URL=https://opt-mainnet.g.alchemy.com/v2/YOUR_KEY

# Alternative Layer 1s
NEAR_RPC_URL=https://rpc.mainnet.near.org
SUI_RPC_URL=https://graphql.mainnet.sui.io/graphql
APTOS_RPC_URL=https://fullnode.mainnet.aptoslabs.com/v1
```

### Testnet Configuration
```env
# Testnet Networks
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
FUJI_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc
```

## Adding New Networks

Switchboard is designed to be extensible. To add support for a new network:

1. **Update SDK Configuration** in `packages/sdk/src/index.ts`
2. **Add Chain ID Mapping** in the `getChainId()` function
3. **Update CLI Commands** to include the new chain
4. **Add RPC Configuration** in the init templates
5. **Update Documentation** in this file

## Network Status and Monitoring

Check the current status of all supported networks:

```bash
switchboard status --chains
```

Validate your configuration across all networks:

```bash
switchboard validate --all
```

## Best Practices

### Network Selection Strategy
1. **Start with Core Networks**: Ethereum, Polygon, Arbitrum, BSC
2. **Add Layer 2s**: Base, Optimism, zkSync for lower fees
3. **Consider Alternative L1s**: Near, Sui, Aptos for specific use cases
4. **Include Emerging Networks**: For early ecosystem advantages

### Multi-Chain Deployment Tips
1. **Test on Testnets First**: Always validate on test networks
2. **Stagger Deployments**: Deploy incrementally to manage risk
3. **Monitor Gas Prices**: Deploy during optimal fee periods
4. **Maintain Consistent Addresses**: Use CREATE2 for deterministic addresses

### RPC Provider Recommendations
- **Primary**: Alchemy, Infura, QuickNode
- **Backup**: Public RPCs for non-critical operations
- **Monitoring**: Set up RPC health checks
- **Rate Limiting**: Implement proper request throttling

## Support and Updates

For the latest network additions and updates:
- Check the [Switchboard Changelog](../CHANGELOG.md)
- Follow [Network Status Updates](../network-status.md)
- Submit [Network Addition Requests](https://github.com/switchboard/issues)

---

**Total Supported Networks**: 50+ chains across all major blockchain ecosystems

This comprehensive network support enables Switchboard to provide truly universal cross-chain deployment capabilities, giving developers access to the entire blockchain ecosystem from a single, unified interface.