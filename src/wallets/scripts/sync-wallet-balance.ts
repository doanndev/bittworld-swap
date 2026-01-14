import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { config } from 'dotenv';
import { join } from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import { ActiveWalletTracker } from '../entities/active-wallet-tracker.entity';
import { WalletHistory, WalletHistoryOption, WalletHistoryType, WalletHistoryStatus } from '../entities/wallet-history.entity';
import { UseWalletNetwork } from '../entities/use-wallet-network.entity';
import { UserWallet } from '../entities/user-wallet.entity';
import { Coin, CoinStatus } from '../../settings/entities/coin.entity';
import { CoinNetwork } from '../../settings/entities/coin-network.entity';
import { Network } from '../../settings/entities/network.entity';

// Load environment variables
config();

/**
 * Script to manually sync wallet balance from onchain to database
 * 
 * Usage:
 *   ts-node -r tsconfig-paths/register src/wallets/scripts/sync-wallet-balance.ts <user_id> [wallet_address]
 * 
 * Examples:
 *   ts-node -r tsconfig-paths/register src/wallets/scripts/sync-wallet-balance.ts 1
 *   ts-node -r tsconfig-paths/register src/wallets/scripts/sync-wallet-balance.ts 1 62i24CDrny3se3NGTRYVWeHheXmedpm4GHqjmo147CCQ
 */

interface Transaction {
  hash: string;
  timestamp: number;
  amount: string;
  from: string;
  to: string;
  coinSymbol: string;
  coinId: number;
  networkSymbol: string;
}

async function syncWalletBalance() {
  const userId = process.argv[2] ? parseInt(process.argv[2], 10) : null;
  const walletAddress = process.argv[3] || null;

  if (!userId || isNaN(userId)) {
    console.error('❌ Error: User ID is required');
    console.log('Usage: ts-node -r tsconfig-paths/register src/wallets/scripts/sync-wallet-balance.ts <user_id> [wallet_address]');
    process.exit(1);
  }

  // Database configuration
  const entitiesPath = join(__dirname, '../../**/*.entity{.ts,.js}');
  
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    username: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_DATABASE || 'my_project',
    entities: [entitiesPath],
    synchronize: false,
    logging: true,
  });

  try {
    console.log('🔌 Connecting to database...');
    await dataSource.initialize();
    console.log('✅ Database connected successfully');

    // Get repositories
    const activeTrackerRepo = dataSource.getRepository(ActiveWalletTracker);
    const walletNetworkRepo = dataSource.getRepository(UseWalletNetwork);
    const walletHistoryRepo = dataSource.getRepository(WalletHistory);
    const userWalletRepo = dataSource.getRepository(UserWallet);
    const coinRepo = dataSource.getRepository(Coin);
    const coinNetworkRepo = dataSource.getRepository(CoinNetwork);
    const networkRepo = dataSource.getRepository(Network);

    console.log(`\n📝 Syncing wallet balance for user ID: ${userId}`);

    // Find wallet networks for user
    let walletNetworks: UseWalletNetwork[] = [];
    if (walletAddress) {
      const wallet = await walletNetworkRepo.findOne({
        where: {
          uwn_user_id: userId,
          uwn_public_key: walletAddress,
        },
        relations: ['network'],
      });
      if (wallet) {
        walletNetworks = [wallet];
      } else {
        console.error(`❌ Wallet with address ${walletAddress} not found for user ${userId}`);
        process.exit(1);
      }
    } else {
      walletNetworks = await walletNetworkRepo.find({
        where: { uwn_user_id: userId },
        relations: ['network'],
      });
    }

    if (walletNetworks.length === 0) {
      console.error(`❌ No wallets found for user ${userId}`);
      process.exit(1);
    }

    console.log(`✅ Found ${walletNetworks.length} wallet(s)`);

    // Get Solana network
    const solanaNetwork = await networkRepo.findOne({
      where: { net_symbol: 'SOL' },
    });

    if (!solanaNetwork) {
      console.error('❌ Solana network not found');
      process.exit(1);
    }

    // Get active coins (SOL and USDT)
    const coins = await coinNetworkRepo.find({
      where: {
        cn_network_id: solanaNetwork.net_id,
        cn_status: 'active' as any,
      },
      relations: ['coin'],
    });

    const activeCoins = coins.filter((cn) => {
      const symbol = cn.coin?.coin_symbol?.toUpperCase();
      return symbol === 'SOL' || symbol === 'USDT';
    });

    console.log(`✅ Found ${activeCoins.length} active coin(s) for Solana`);
    console.log(`\n📋 Active coin networks in database:`);
    for (const cn of activeCoins) {
      console.log(`   - ${cn.coin?.coin_symbol || 'N/A'}: ${cn.cn_coin_mint} (Coin ID: ${cn.cn_coin_id})`);
    }
    console.log('');

    // Process each wallet
    for (const walletNetwork of walletNetworks) {
      if (walletNetwork.network?.net_symbol !== 'SOL') {
        console.log(`⚠️  Skipping non-Solana wallet: ${walletNetwork.network?.net_symbol}`);
        continue;
      }

      const address = walletNetwork.uwn_public_key;
      console.log(`\n📝 Processing wallet: ${address}`);

      // Extend or create ActiveWalletTracker
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // +1 hour

      let tracker = await activeTrackerRepo.findOne({
        where: {
          awt_address: address,
        },
      });

      if (tracker) {
        tracker.awt_last_accessed_at = now;
        tracker.awt_expires_at = expiresAt;
        await activeTrackerRepo.save(tracker);
        console.log(`✅ Extended ActiveWalletTracker (ID: ${tracker.awt_id})`);
      } else {
        tracker = activeTrackerRepo.create({
          uwn_id: walletNetwork.uwn_id,
          awt_last_accessed_at: now,
          awt_expires_at: expiresAt,
          awt_network_id: solanaNetwork.net_id,
          awt_user_id: userId,
          awt_address: address,
        });
        tracker = await activeTrackerRepo.save(tracker);
        console.log(`✅ Created ActiveWalletTracker (ID: ${tracker.awt_id})`);
      }

      // Get transactions from blockchain
      const solanaRpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
      const isDevnet = solanaRpcUrl.includes('devnet');
      
      console.log(`🔗 Connecting to Solana ${isDevnet ? 'DEVNET' : 'MAINNET'}...`);
      const connection = new Connection(solanaRpcUrl, 'confirmed');
      const publicKey = new PublicKey(address);

      // Get transaction signatures
      const signatures = await connection.getSignaturesForAddress(publicKey, { limit: 100 });
      console.log(`✅ Found ${signatures.length} transaction signature(s)`);

      let newTransactionsCount = 0;
      let totalDeposit = 0;

      // Process each transaction
      for (const sig of signatures) {
        try {
          // Check if transaction already exists
          const existing = await walletHistoryRepo.findOne({
            where: { wh_hash: sig.signature },
          });

          if (existing) {
            console.log(`  ⏭️  Transaction ${sig.signature.substring(0, 16)}... already exists, skipping`);
            continue; // Skip if already exists
          }

          console.log(`  🔍 Processing transaction: ${sig.signature.substring(0, 32)}...`);

          // Get transaction details
          const tx = await connection.getTransaction(sig.signature, {
            maxSupportedTransactionVersion: 0,
          });

          if (!tx || !tx.meta) {
            console.log(`  ⚠️  Transaction ${sig.signature.substring(0, 16)}... has no meta data`);
            continue;
          }

          // Parse transaction
          const preBalances = tx.meta.preBalances || [];
          const postBalances = tx.meta.postBalances || [];
          
          // Safely get account keys - getAccountKeys() returns MessageAccountKeys
          let accountKeys: any = null;
          try {
            accountKeys = tx.transaction.message.getAccountKeys();
          } catch (error) {
            console.warn(`  ⚠️  Error getting account keys for tx ${sig.signature}`);
            continue;
          }

          if (!accountKeys) {
            continue;
          }

          // Get static keys array (main account keys)
          const staticKeys = accountKeys.staticKeys || [];
          const maxLength = Math.min(staticKeys.length, preBalances.length, postBalances.length);

          console.log(`     Found ${staticKeys.length} account keys, ${preBalances.length} balance entries`);

          // Check SOL native transfers
          for (let i = 0; i < maxLength; i++) {
            const accountKey = staticKeys[i];
            if (!accountKey) continue;

            let accountAddress: string = '';
            try {
              if (accountKey && typeof accountKey.toBase58 === 'function') {
                accountAddress = accountKey.toBase58();
              } else {
                continue;
              }
            } catch (error) {
              continue;
            }

            if (accountAddress === address) {
              const balanceChange = postBalances[i] - preBalances[i];
              console.log(`     ✅ Found target address at index ${i}`);
              console.log(`        Pre-balance: ${(preBalances[i] / 1e9).toFixed(8)} SOL`);
              console.log(`        Post-balance: ${(postBalances[i] / 1e9).toFixed(8)} SOL`);
              console.log(`        Balance change: ${(balanceChange / 1e9).toFixed(8)} SOL`);
              
              if (balanceChange > 0) {
                const solCoin = activeCoins.find((c) => c.coin?.coin_symbol === 'SOL');
                if (solCoin) {
                  // Create deposit record
                  const depositHistory = walletHistoryRepo.create({
                    wh_wallet_network_id: walletNetwork.uwn_id,
                    wh_type: WalletHistoryType.CRYPTO,
                    wh_option: WalletHistoryOption.DEPOSIT,
                    wh_coins: solCoin.cn_coin_id,
                    wh_amount: balanceChange / 1e9, // Convert lamports to SOL
                    wh_hash: sig.signature,
                    wh_status: WalletHistoryStatus.SUCCESS,
                    wh_user: userId,
                  });

                  await walletHistoryRepo.save(depositHistory);
                  newTransactionsCount++;
                  totalDeposit += balanceChange / 1e9;
                  console.log(`  ✅ Created deposit: ${(balanceChange / 1e9).toFixed(8)} SOL (tx: ${sig.signature.substring(0, 16)}...)`);
                } else {
                  console.log(`  ⚠️  SOL coin not found in active coins`);
                }
              } else if (balanceChange < 0) {
                console.log(`  ℹ️  Balance decreased (withdrawal): ${(balanceChange / 1e9).toFixed(8)} SOL`);
              } else {
                console.log(`  ℹ️  No balance change (balanceChange = 0)`);
              }
            } else if (i < 3) {
              // Log first 3 accounts for debugging
              console.log(`     Account ${i}: ${accountAddress.substring(0, 16)}... (not target)`);
            }
          }

          // Check token transfers (SPL tokens)
          if (tx.meta.postTokenBalances) {
            console.log(`     🔍 Found ${tx.meta.postTokenBalances.length} token balance(s) in transaction`);
            for (const balance of tx.meta.postTokenBalances) {
              if (balance.owner === address) {
                const mint = balance.mint;
                console.log(`     🪙 Token mint: ${mint}`);
                console.log(`        Owner: ${balance.owner}`);
                console.log(`        Amount: ${balance.uiTokenAmount.uiAmountString || '0'}`);
                
                const coin = activeCoins.find((c) => c.cn_coin_mint === mint);
                if (coin) {
                  console.log(`        ✅ Match found: ${coin.coin?.coin_symbol} (Coin ID: ${coin.cn_coin_id})`);
                  const preBalance = tx.meta.preTokenBalances?.find(
                    (b) => b.accountIndex === balance.accountIndex,
                  );
                  const preAmount = parseFloat(preBalance?.uiTokenAmount.uiAmountString || '0');
                  const postAmount = parseFloat(balance.uiTokenAmount.uiAmountString || '0');
                  const amount = postAmount - preAmount;
                  
                  console.log(`        Pre-amount: ${preAmount}`);
                  console.log(`        Post-amount: ${postAmount}`);
                  console.log(`        Amount change: ${amount}`);
                  
                  if (amount > 0) {
                    // Check if already exists
                    const existing = await walletHistoryRepo.findOne({
                      where: { wh_hash: sig.signature },
                    });

                    if (!existing) {
                      const depositHistory = walletHistoryRepo.create({
                        wh_wallet_network_id: walletNetwork.uwn_id,
                        wh_type: WalletHistoryType.CRYPTO,
                        wh_option: WalletHistoryOption.DEPOSIT,
                        wh_coins: coin.cn_coin_id,
                        wh_amount: amount,
                        wh_hash: sig.signature,
                        wh_status: WalletHistoryStatus.SUCCESS,
                        wh_user: userId,
                      });

                      await walletHistoryRepo.save(depositHistory);
                      newTransactionsCount++;
                      totalDeposit += amount;
                      console.log(`  ✅ Created deposit: ${amount} ${coin.coin?.coin_symbol} (tx: ${sig.signature.substring(0, 16)}...)`);
                    } else {
                      console.log(`  ⏭️  Transaction already exists, skipping`);
                    }
                  } else if (amount < 0) {
                    console.log(`  ℹ️  Token balance decreased (withdrawal): ${amount}`);
                  } else {
                    console.log(`  ℹ️  No token balance change (amount = 0)`);
                  }
                } else {
                  console.log(`        ❌ No match in active coins - mint not found in database`);
                  console.log(`        Active mints in DB:`);
                  for (const cn of activeCoins) {
                    if (cn.cn_coin_mint) {
                      console.log(`          - ${cn.coin?.coin_symbol}: ${cn.cn_coin_mint}`);
                    }
                  }
                }
              } else {
                console.log(`     🪙 Token mint: ${balance.mint} (owner: ${balance.owner}, not target address)`);
              }
            }
          } else {
            console.log(`     ℹ️  No token balances in this transaction`);
          }
        } catch (error: any) {
          console.warn(`  ⚠️  Error processing transaction ${sig.signature}: ${error.message}`);
        }
      }

      console.log(`\n✅ Processed wallet ${address}:`);
      console.log(`   - New transactions: ${newTransactionsCount}`);
      console.log(`   - Total deposit: ${totalDeposit.toFixed(8)}`);

      // Update balance for all coins
      for (const coinNetwork of activeCoins) {
        const coinId = coinNetwork.cn_coin_id;
        const coinSymbol = coinNetwork.coin?.coin_symbol || '';

        // Calculate balance
        const totalDeposit = await walletHistoryRepo
          .createQueryBuilder('wh')
          .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
          .where('wh.wh_coins = :coinId', { coinId })
          .andWhere('wh.wh_user = :userId', { userId })
          .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.DEPOSIT })
          .getRawOne();

        const totalWithdraw = await walletHistoryRepo
          .createQueryBuilder('wh')
          .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
          .where('wh.wh_coins = :coinId', { coinId })
          .andWhere('wh.wh_user = :userId', { userId })
          .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.WITHDRAW })
          .getRawOne();

        const newBalance = parseFloat(totalDeposit?.total || '0') - parseFloat(totalWithdraw?.total || '0');

        // Update or create user wallet
        let userWallet = await userWalletRepo.findOne({
          where: {
            uw_user_id: userId,
            uw_wallet_coins: coinId,
          },
        });

        if (!userWallet) {
          userWallet = userWalletRepo.create({
            uw_user_id: userId,
            uw_wallet_coins: coinId,
            uw_balance: 0,
            uw_wallet_type: 'crypto' as any,
          });
        }

        userWallet.uw_balance = Math.max(0, newBalance);
        await userWalletRepo.save(userWallet);
        console.log(`   - ${coinSymbol} balance: ${userWallet.uw_balance.toFixed(8)}`);
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log('✅ WALLET SYNC COMPLETED');
    console.log('='.repeat(60));

  } catch (error) {
    console.error('❌ Error syncing wallet balance:', error);
    throw error;
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
      console.log('\n🔌 Database connection closed');
    }
  }
}

// Run the script
syncWalletBalance()
  .then(() => {
    console.log('\n✨ Script completed successfully!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Script failed:', error);
    process.exit(1);
  });

