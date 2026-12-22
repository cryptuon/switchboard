import { Command } from 'commander';
import chalk from 'chalk';
import { ConnectorFactory } from '@switchboard/oracle-service';

export interface NetworkChainInfo {
  name: string;
  id: number;
  description: string;
  isTestnet: boolean;
}

export interface NetworkGroup {
  key: string;
  title: string;
  chains: NetworkChainInfo[];
}

export interface NetworksFilterOptions {
  category?: string;
  testnet?: boolean;
  mainnet?: boolean;
  devMode?: boolean;
  prodMode?: boolean;
}

const CATEGORY_TITLES: Record<string, string> = {
  evm: '🌐 Ethereum Virtual Machine (EVM) Chains',
  layer2: '⚡ Layer 2 Solutions',
  'alt-l1': '🚀 Alternative Layer 1 Blockchains',
  emerging: '🌟 Emerging Networks',
  testnet: '🧪 Testnet Networks',
};

const CHAIN_DESCRIPTIONS: Record<string, string> = {
  ethereum: 'Ethereum Mainnet - The original smart contract platform',
  polygon: 'Polygon - Fast and low-cost Ethereum scaling',
  arbitrum: 'Arbitrum - Optimistic rollup for Ethereum',
  optimism: 'Optimism - Fast Ethereum Layer 2',
  bsc: 'BNB Smart Chain - High performance blockchain',
  avalanche: 'Avalanche C-Chain - Fast consensus platform',
  fantom: 'Fantom - DAG-based smart contract platform',
  base: 'Base - Coinbase Layer 2 on Ethereum',
  zksync: 'zkSync Era - Zero-knowledge rollup',
  polygonzkevm: 'Polygon zkEVM - zk-powered scaling',
  linea: 'Linea - ConsenSys zkEVM rollup',
  mantle: 'Mantle - Modular blockchain stack',
  scroll: 'Scroll - zkEVM rollup for Ethereum',
  near: 'NEAR Protocol - Sharded proof-of-stake blockchain',
  cosmos: 'Cosmos Hub - Internet of blockchains',
  terra: 'Terra - Programmable money for the web',
  sui: 'Sui - Next-gen smart contract platform',
  aptos: 'Aptos - Scalable Layer 1 blockchain',
  celestia: 'Celestia - Modular data availability network',
  kroma: 'Kroma - Optimistic rollup with ZK fault proofs',
  celo: 'Celo - Mobile-first blockchain platform',
  gnosis: 'Gnosis Chain - Community-owned network',
  sepolia: 'Sepolia - Ethereum testnet',
  goerli: 'Goerli - Ethereum testnet (deprecated)',
  mumbai: 'Mumbai - Polygon testnet',
  fuji: 'Fuji - Avalanche testnet',
};

function buildChainInfo(chainName: string): NetworkChainInfo | null {
  if (!ConnectorFactory.hasWorkingConnector(chainName)) {
    return null;
  }
  const config = ConnectorFactory.getChainConfig(chainName);
  if (!config || typeof config.chainId !== 'number') {
    return null;
  }
  const isTestnet = ConnectorFactory.isTestnet(chainName);
  return {
    name: chainName,
    id: config.chainId,
    description:
      CHAIN_DESCRIPTIONS[chainName] ??
      `${chainName} (${config.networkType ?? 'evm'}${isTestnet ? ' testnet' : ''})`,
    isTestnet,
  };
}

export function getListedNetworkGroups(options: NetworksFilterOptions = {}): {
  groups: NetworkGroup[];
  unknownCategory?: string;
} {
  const supported = ConnectorFactory.getSupportedChains();
  const categoryOrder = ['evm', 'layer2', 'alt-l1', 'emerging', 'testnet'];
  const requestedCategories = options.category ? [options.category] : categoryOrder;

  const onlyTestnet = Boolean(options.testnet || options.devMode);
  const onlyMainnet = Boolean(options.mainnet || options.prodMode);

  const groups: NetworkGroup[] = [];
  const seen = new Set<string>();
  const deduplicate = !options.category;
  for (const category of requestedCategories) {
    if (!supported[category] || !CATEGORY_TITLES[category]) {
      return { groups: [], unknownCategory: category };
    }
    if (onlyTestnet && category !== 'testnet') {
      continue;
    }
    if (onlyMainnet && category === 'testnet') {
      continue;
    }

    const chains = supported[category]
      .map(buildChainInfo)
      .filter((entry): entry is NetworkChainInfo => entry !== null)
      .filter((entry) => {
        if (onlyTestnet) return entry.isTestnet;
        if (onlyMainnet) return !entry.isTestnet;
        if (deduplicate && category !== 'testnet' && entry.isTestnet) return false;
        return true;
      })
      .filter((entry) => {
        if (!deduplicate) return true;
        if (seen.has(entry.name)) return false;
        seen.add(entry.name);
        return true;
      });

    if (chains.length > 0) {
      groups.push({
        key: category,
        title: CATEGORY_TITLES[category],
        chains,
      });
    }
  }

  return { groups };
}

export const networksCommand = new Command('networks')
  .description('List all supported networks and chains')
  .option('-c, --category <category>', 'Filter by category (evm, layer2, alt-l1, emerging, testnet)')
  .option('-t, --testnet', 'Show testnet networks only')
  .option('-m, --mainnet', 'Show mainnet networks only')
  .option('--dev-mode', 'Show development mode (testnet) networks')
  .option('--prod-mode', 'Show production mode (mainnet) networks')
  .action(async (options: NetworksFilterOptions) => {
    console.log(chalk.blue('🌐 Switchboard Supported Networks\n'));

    const { groups, unknownCategory } = getListedNetworkGroups(options);
    if (unknownCategory) {
      console.log(chalk.red(`❌ Unknown category: ${unknownCategory}`));
      return;
    }

    for (const networkGroup of groups) {
      console.log(chalk.cyan(networkGroup.title));
      console.log(chalk.gray('─'.repeat(Math.max(1, networkGroup.title.length - 4))));

      networkGroup.chains.forEach((chain) => {
        const chainId = chain.id < 99990000 ? `Chain ID: ${chain.id}` : 'Custom ID';
        console.log(`${chalk.green('●')} ${chalk.bold(chain.name.padEnd(18))} ${chalk.gray(`(${chainId})`)}`);
        console.log(`  ${chalk.gray(chain.description)}`);
        console.log('');
      });
    }

    if (!options.category) {
      console.log(chalk.blue('📚 Usage Examples:'));
      console.log(chalk.gray('• Initialize with multiple chains:'));
      console.log(chalk.yellow('  switchboard init --chains ethereum,polygon,arbitrum,bsc'));
      console.log(chalk.gray('• Deploy to Layer 2 networks:'));
      console.log(chalk.yellow('  switchboard deploy --chains base,optimism,zksync,linea'));
      console.log(chalk.gray('• Use alternative blockchains:'));
      console.log(chalk.yellow('  switchboard init --chains near,sui,aptos,cosmos'));

      console.log(chalk.blue('\n🔧 Network Commands:'));
      console.log(chalk.gray('• View EVM chains only:'));
      console.log(chalk.yellow('  switchboard networks --category evm'));
      console.log(chalk.gray('• View Layer 2 solutions:'));
      console.log(chalk.yellow('  switchboard networks --category layer2'));
      console.log(chalk.gray('• View testnets only:'));
      console.log(chalk.yellow('  switchboard networks --testnet'));

      const uniqueChains = new Set(groups.flatMap((group) => group.chains.map((chain) => chain.name)));
      console.log(chalk.green(`\n✨ Total supported networks: ${uniqueChains.size}`));
      console.log(chalk.blue('📖 For detailed information, see: docs/supported-chains.md'));
    }
  });
