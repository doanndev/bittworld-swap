import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { createClient } from 'redis';
import * as fs from 'fs';
import * as path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import { ethers } from 'ethers';
import { ActiveWalletTracker } from './entities/active-wallet-tracker.entity';
import { Coin, CoinStatus } from '../settings/entities/coin.entity';
import { Network, NetworkStatus } from '../settings/entities/network.entity';
import { CoinNetwork } from '../settings/entities/coin-network.entity';
import { WalletHistory, WalletHistoryOption, WalletHistoryType, WalletHistoryStatus } from './entities/wallet-history.entity';
import { UseWalletNetwork } from './entities/use-wallet-network.entity';
import { UserWallet } from './entities/user-wallet.entity';
import { Swap, SwapStatus } from '../swaps/entities/swap.entity';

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

interface CacheEntry {
  data: Transaction[];
  expiresAt: number;
}

@Injectable()
export class OnchainMonitorService {
  private readonly logger = new Logger(OnchainMonitorService.name);
  private redisClient: any = null;
  private readonly storageDir = path.join(process.cwd(), 'storage', 'transactions');
  // RAM cache fallback khi Redis không khả dụng
  private readonly ramCache = new Map<string, CacheEntry>();
  private readonly cacheTTL = 30 * 24 * 60 * 60 * 1000; // 30 ngày (milliseconds)

  constructor(
    @InjectRepository(ActiveWalletTracker)
    private readonly activeWalletTrackerRepository: Repository<ActiveWalletTracker>,
    @InjectRepository(Coin)
    private readonly coinRepository: Repository<Coin>,
    @InjectRepository(Network)
    private readonly networkRepository: Repository<Network>,
    @InjectRepository(CoinNetwork)
    private readonly coinNetworkRepository: Repository<CoinNetwork>,
    @InjectRepository(WalletHistory)
    private readonly walletHistoryRepository: Repository<WalletHistory>,
    @InjectRepository(UseWalletNetwork)
    private readonly useWalletNetworkRepository: Repository<UseWalletNetwork>,
    @InjectRepository(UserWallet)
    private readonly userWalletRepository: Repository<UserWallet>,
    @InjectRepository(Swap)
    private readonly swapRepository: Repository<Swap>,
    private readonly configService: ConfigService,
  ) {
    this.initializeRedis();
    this.ensureStorageDir();
  }

  /**
   * Khởi tạo Redis client
   */
  private async initializeRedis() {
    try {
      const redisUrl = this.configService.get<string>('REDIS_URL') || 'redis://localhost:6379';
      this.redisClient = createClient({ url: redisUrl });
      this.redisClient.on('error', (err) => {
        this.logger.warn(`Redis connection error: ${err.message}, will use RAM cache`);
        this.redisClient = null;
      });
      await this.redisClient.connect();
      this.logger.log('Redis client connected');
    } catch (error) {
      this.logger.warn('Redis not available, will use RAM cache and file storage');
      this.redisClient = null;
    }
  }

  /**
   * Dọn dẹp RAM cache (xóa các entry đã hết hạn)
   */
  private cleanupRamCache() {
    const now = Date.now();
    for (const [key, entry] of this.ramCache.entries()) {
      if (entry.expiresAt < now) {
        this.ramCache.delete(key);
      }
    }
  }

  /**
   * Đảm bảo thư mục storage tồn tại
   */
  private ensureStorageDir() {
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  /**
   * Cron job chạy mỗi 2 phút
   */
  @Cron('*/2 * * * *')
  async handleOnchainMonitoring() {
    this.logger.log('Starting onchain monitoring job...');
    
    // Dọn dẹp RAM cache định kỳ
    this.cleanupRamCache();

    try {
      // Bước 1: Lấy danh sách active wallet trackers còn thời hạn
      const now = new Date();
      const activeTrackers = await this.activeWalletTrackerRepository
        .createQueryBuilder('awt')
        .leftJoinAndSelect('awt.network', 'network')
        .leftJoinAndSelect('awt.user', 'user')
        .where('awt.awt_expires_at > :now', { now })
        .getMany();

      if (activeTrackers.length === 0) {
        this.logger.log('No active wallet trackers found');
        return;
      }

      // Kiểm tra SOL và USDT có active không
      const solCoin = await this.coinRepository.findOne({
        where: { coin_symbol: 'SOL', coin_status: CoinStatus.ACTIVE },
      });
      const usdtCoin = await this.coinRepository.findOne({
        where: { coin_symbol: 'USDT', coin_status: CoinStatus.ACTIVE },
      });

      if (!solCoin && !usdtCoin) {
        this.logger.log('SOL and USDT are not active, skipping monitoring');
        return;
      }

      // Nhóm theo network
      const trackersByNetwork = new Map<string, ActiveWalletTracker[]>();
      for (const tracker of activeTrackers) {
        const networkSymbol = tracker.network?.net_symbol || 'UNKNOWN';
        if (!trackersByNetwork.has(networkSymbol)) {
          trackersByNetwork.set(networkSymbol, []);
        }
        trackersByNetwork.get(networkSymbol)!.push(tracker);
      }

      // Xử lý từng network
      const networkPromises: Promise<void>[] = [];
      for (const [networkSymbol, trackers] of trackersByNetwork.entries()) {
        if (networkSymbol === 'SOL') {
          // SOL xử lý tuần tự
          networkPromises.push(this.processNetworkSequentially(networkSymbol, trackers));
        } else {
          // ETH/BNB xử lý song song
          networkPromises.push(this.processNetworkParallel(networkSymbol, trackers));
        }
      }

      await Promise.all(networkPromises);

      // Bước 3: Cập nhật balance cho tất cả users
      await this.updateAllUserBalances();

      this.logger.log('Onchain monitoring job completed');
    } catch (error) {
      this.logger.error(`Error in onchain monitoring: ${error.message}`, error.stack);
    }
  }

  /**
   * Xử lý network tuần tự (SOL)
   */
  private async processNetworkSequentially(
    networkSymbol: string,
    trackers: ActiveWalletTracker[],
  ): Promise<void> {
    for (const tracker of trackers) {
      await this.processWalletTracker(tracker);
    }
  }

  /**
   * Xử lý network song song (ETH/BNB)
   */
  private async processNetworkParallel(
    networkSymbol: string,
    trackers: ActiveWalletTracker[],
  ): Promise<void> {
    await Promise.all(trackers.map((tracker) => this.processWalletTracker(tracker)));
  }

  /**
   * Xử lý từng wallet tracker
   */
  private async processWalletTracker(tracker: ActiveWalletTracker): Promise<void> {
    try {
      // 2.1. Lấy thông tin coins
      const coins = await this.getActiveCoinsForNetwork(tracker.awt_network_id);
      if (coins.length === 0) {
        return;
      }

      // 2.2. Lấy transactions từ cache/file
      const cachedTransactions = await this.getTransactionsFromCache(
        tracker.network?.net_symbol || 'UNKNOWN',
        tracker.awt_address,
        coins,
      );

      // 2.3. Kiểm tra xung đột với database
      const hasConflict = await this.checkConflictWithDatabase(
        cachedTransactions,
        tracker.awt_address,
      );

      // 2.4. Lấy transactions từ blockchain
      const blockchainTransactions = await this.getTransactionsFromBlockchain(
        tracker,
        coins,
        hasConflict,
      );

      // 2.5. Lưu vào cache và file
      const finalTransactions = await this.mergeAndSaveTransactions(
        cachedTransactions,
        blockchainTransactions,
        tracker.network?.net_symbol || 'UNKNOWN',
        tracker.awt_address,
      );

      // 2.6. Sync với database
      await this.syncWithDatabase(finalTransactions, tracker);
    } catch (error) {
      this.logger.error(
        `Error processing tracker ${tracker.awt_id}: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Lấy danh sách coins active cho network (chỉ SOL và USDT)
   */
  private async getActiveCoinsForNetwork(networkId: number): Promise<CoinNetwork[]> {
    const coinNetworks = await this.coinNetworkRepository.find({
      where: {
        cn_network_id: networkId,
        cn_status: 'active' as any,
      },
      relations: ['coin'],
    });

    // Chỉ lọc SOL và USDT
    return coinNetworks.filter((cn) => {
      const symbol = cn.coin?.coin_symbol || '';
      return symbol === 'SOL' || symbol === 'USDT';
    });
  }

  /**
   * Lấy transactions từ cache/file
   */
  private async getTransactionsFromCache(
    networkSymbol: string,
    address: string,
    coins: CoinNetwork[],
  ): Promise<Transaction[]> {
    const cacheKey = `onchain_tx_${networkSymbol}_${address}`;
    const coinMints = coins.map((cn) => cn.cn_coin_mint);

    // 1. Kiểm tra Redis cache
    if (this.redisClient) {
      try {
        const cached = await this.redisClient.get(cacheKey);
        if (cached) {
          const transactions: Transaction[] = JSON.parse(cached);
          // Cập nhật RAM cache
          this.setRamCache(cacheKey, transactions);
          return this.filterTransactionsByCoins(transactions, coinMints);
        }
      } catch (error) {
        this.logger.warn(`Redis cache read error: ${error.message}, trying RAM cache`);
        this.redisClient = null; // Đánh dấu Redis không khả dụng
      }
    }

    // 2. Kiểm tra RAM cache
    const ramCacheEntry = this.ramCache.get(cacheKey);
    if (ramCacheEntry && ramCacheEntry.expiresAt > Date.now()) {
      this.logger.debug(`Using RAM cache for ${cacheKey}`);
      return this.filterTransactionsByCoins(ramCacheEntry.data, coinMints);
    }

    // 3. Kiểm tra file storage
    const filePath = path.join(this.storageDir, `${networkSymbol}_${address}.json`);
    if (fs.existsSync(filePath)) {
      try {
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        const transactions: Transaction[] = JSON.parse(fileContent);
        const filtered = this.filterTransactionsByCoins(transactions, coinMints);

        // Lưu vào RAM cache
        this.setRamCache(cacheKey, filtered);

        // Tạo lại Redis cache nếu có
        if (this.redisClient) {
          try {
            await this.redisClient.setEx(
              cacheKey,
              30 * 24 * 60 * 60, // 30 ngày
              JSON.stringify(filtered),
            );
          } catch (error) {
            this.logger.warn(`Redis cache write error: ${error.message}`);
            this.redisClient = null;
          }
        }

        return filtered;
      } catch (error) {
        this.logger.warn(`File storage read error: ${error.message}`);
      }
    }

    return [];
  }

  /**
   * Lưu vào RAM cache
   */
  private setRamCache(key: string, data: Transaction[]): void {
    this.cleanupRamCache(); // Dọn dẹp trước khi thêm mới
    this.ramCache.set(key, {
      data,
      expiresAt: Date.now() + this.cacheTTL,
    });
  }

  /**
   * Lấy từ RAM cache
   */
  private getRamCache(key: string): Transaction[] | null {
    const entry = this.ramCache.get(key);
    if (entry && entry.expiresAt > Date.now()) {
      return entry.data;
    }
    if (entry) {
      this.ramCache.delete(key); // Xóa entry đã hết hạn
    }
    return null;
  }

  /**
   * Filter transactions theo coin mints
   */
  private filterTransactionsByCoins(
    transactions: Transaction[],
    coinMints: string[],
  ): Transaction[] {
    // Filter transactions có coin mint trong danh sách
    return transactions.filter((tx) => {
      // Với Solana, cần check mint address trong transaction
      // Với EVM, cần check contract address
      // Tạm thời return true để không filter, sẽ được implement chi tiết sau
      return true;
    });
  }

  /**
   * Kiểm tra xung đột với database
   */
  private async checkConflictWithDatabase(
    cachedTransactions: Transaction[],
    address: string,
  ): Promise<boolean> {
    if (cachedTransactions.length === 0) return false;

    const hashes = cachedTransactions.map((tx) => tx.hash);
    const dbTransactions = await this.walletHistoryRepository
      .createQueryBuilder('wh')
      .where('wh.wh_hash IN (:...hashes)', { hashes })
      .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.DEPOSIT })
      .getMany();

    for (const cachedTx of cachedTransactions) {
      const dbTx = dbTransactions.find((dtx) => dtx.wh_hash === cachedTx.hash);
      if (dbTx && parseFloat(dbTx.wh_amount.toString()) !== parseFloat(cachedTx.amount)) {
        return true; // Có xung đột
      }
    }

    return false;
  }

  /**
   * Lấy transactions từ blockchain
   */
  private async getTransactionsFromBlockchain(
    tracker: ActiveWalletTracker,
    coins: CoinNetwork[],
    hasConflict: boolean,
  ): Promise<Transaction[]> {
    const networkSymbol = tracker.network?.net_symbol || 'UNKNOWN';
    const address = tracker.awt_address;

    try {
      if (networkSymbol === 'SOL') {
        return await this.getSolanaTransactions(address, coins, hasConflict);
      } else if (networkSymbol === 'ETH' || networkSymbol === 'BNB') {
        return await this.getEVMTransactions(address, coins, hasConflict, networkSymbol);
      }
    } catch (error) {
      this.logger.error(`Error fetching blockchain transactions: ${error.message}`);
    }

    return [];
  }

  /**
   * Detect Solana network from RPC URL
   * Returns: 'devnet' | 'testnet' | 'mainnet'
   * 
   * Note: This uses simple string matching. For more accuracy, you could
   * query the RPC endpoint using connection.getGenesisHash() and compare
   * with known genesis hashes, but that adds an extra RPC call.
   */
  private detectSolanaNetwork(rpcUrl: string): 'devnet' | 'testnet' | 'mainnet' {
    const urlLower = rpcUrl.toLowerCase();
    
    if (urlLower.includes('devnet')) {
      return 'devnet';
    }
    
    if (urlLower.includes('testnet')) {
      return 'testnet';
    }
    
    // Default to mainnet if not explicitly devnet/testnet
    // This includes:
    // - https://api.mainnet-beta.solana.com
    // - Custom RPC endpoints (Helius, QuickNode, etc.)
    return 'mainnet';
  }

  /**
   * Lấy transactions từ Solana
   */
  private async getSolanaTransactions(
    address: string,
    coins: CoinNetwork[],
    hasConflict: boolean,
  ): Promise<Transaction[]> {
    const transactions: Transaction[] = [];
    const solscanApiKey = this.configService.get<string>('SOLSCAN_API_KEY');
    const solanaRpcUrl = this.configService.get<string>('SOLANA_RPC_URL') || 'https://api.mainnet-beta.solana.com';

    // Detect network from RPC URL
    const network = this.detectSolanaNetwork(solanaRpcUrl);
    const isDevnet = network === 'devnet';
    const isTestnet = network === 'testnet';
    const isMainnet = network === 'mainnet';
    
    // Log detected network for debugging
    this.logger.debug(`Network detection from RPC URL: ${solanaRpcUrl}`);
    this.logger.debug(`Detected network: ${network.toUpperCase()}`);

    try {
      // Try Solscan API first (only for mainnet, devnet/testnet Solscan API may not be reliable)
      if (solscanApiKey && !hasConflict && isMainnet) {
        try {
          const limit = hasConflict ? 500 : 100;
          const solscanUrl = `https://api.solscan.io/account/transaction?account=${address}&limit=${limit}`;

          this.logger.log(`Attempting Solscan API for ${address}...`);

          const response = await fetch(solscanUrl, {
            headers: { 'token': solscanApiKey },
            signal: AbortSignal.timeout(10000), // 10 second timeout
          });

          if (response.ok) {
            const data = await response.json();
            this.logger.log(`Solscan API response received for ${address}`);
            // Parse Solscan response và convert sang Transaction[]
            // Implementation sẽ phụ thuộc vào format response của Solscan
            // For now, fall through to RPC method
          } else {
            this.logger.warn(`Solscan API returned status ${response.status}, falling back to RPC`);
          }
        } catch (solscanError: any) {
          // Solscan API failed, fallback to RPC
          this.logger.warn(`Solscan API failed: ${solscanError.message}, falling back to RPC`);
        }
      } else if (solscanApiKey && !hasConflict && (isDevnet || isTestnet)) {
        // Devnet/Testnet: Skip Solscan API (may not be available or reliable)
        this.logger.log(`Skipping Solscan API for ${isDevnet ? 'DEVNET' : 'TESTNET'}, using RPC directly`);
      }

      // Fallback: Sử dụng RPC
      this.logger.log(`Using Solana RPC: ${solanaRpcUrl} (${isDevnet ? 'DEVNET' : isTestnet ? 'TESTNET' : 'MAINNET'})`);
      const connection = new Connection(solanaRpcUrl, 'confirmed');
      const publicKey = new PublicKey(address);
      const limit = hasConflict ? 500 : 100;

      const signatures = await connection.getSignaturesForAddress(publicKey, { limit });
      for (const sig of signatures) {
        try {
          const tx = await connection.getTransaction(sig.signature, {
            maxSupportedTransactionVersion: 0,
          });

          if (tx && tx.meta) {
            // Parse Solana transaction để extract token transfers
            const preBalances = tx.meta.preBalances || [];
            const postBalances = tx.meta.postBalances || [];
            
            // Safely get account keys - getAccountKeys() returns MessageAccountKeys which is iterable
            let accountKeys: any = null;
            try {
              accountKeys = tx.transaction.message.getAccountKeys();
            } catch (error) {
              this.logger.warn(`Error getting account keys for tx ${sig.signature}: ${error.message}`);
              continue;
            }

            if (!accountKeys) {
              continue;
            }

            // Get static keys array (main account keys)
            const staticKeys = accountKeys.staticKeys || [];
            const maxLength = Math.min(staticKeys.length, preBalances.length, postBalances.length);

            // Check SOL native transfers
            for (let i = 0; i < maxLength; i++) {
              // Safely get account key
              const accountKey = staticKeys[i];
              if (!accountKey) {
                continue;
              }

              let accountAddress: string = '';
              try {
                if (accountKey && typeof accountKey.toBase58 === 'function') {
                  accountAddress = accountKey.toBase58();
                } else {
                  continue; // Skip if not a valid PublicKey
                }
              } catch (error) {
                this.logger.warn(`Error converting account key to base58 at index ${i} for tx ${sig.signature}: ${error.message}`);
                continue;
              }

              if (accountAddress === address) {
                const balanceChange = postBalances[i] - preBalances[i];
                if (balanceChange > 0) {
                  const solCoin = coins.find((c) => c.coin?.coin_symbol === 'SOL');
                  if (solCoin) {
                    // Safely get from address (first account is usually the fee payer/sender)
                    let fromAddress = '';
                    try {
                      const firstAccountKey = staticKeys[0];
                      if (firstAccountKey && typeof firstAccountKey.toBase58 === 'function') {
                        fromAddress = firstAccountKey.toBase58();
                      }
                    } catch (error) {
                      // If can't get from address, leave it empty
                    }

                    transactions.push({
                      hash: sig.signature,
                      timestamp: sig.blockTime || Math.floor(Date.now() / 1000),
                      amount: (balanceChange / 1e9).toString(), // Convert lamports to SOL
                      from: fromAddress,
                      to: address,
                      coinSymbol: 'SOL',
                      coinId: solCoin.cn_coin_id,
                      networkSymbol: 'SOL',
                    });
                  }
                }
              }
            }

            // Check token transfers (SPL tokens)
            if (tx.meta.postTokenBalances) {
              for (const balance of tx.meta.postTokenBalances) {
                if (balance.owner === address) {
                  const mint = balance.mint;
                  const coin = coins.find((c) => c.cn_coin_mint === mint);
                  if (coin) {
                    const preBalance = tx.meta.preTokenBalances?.find(
                      (b) => b.accountIndex === balance.accountIndex,
                    );
                    const amount = parseFloat(balance.uiTokenAmount.uiAmountString || '0') -
                      parseFloat(preBalance?.uiTokenAmount.uiAmountString || '0');
                    if (amount > 0) {
                      transactions.push({
                        hash: sig.signature,
                        timestamp: sig.blockTime || Math.floor(Date.now() / 1000),
                        amount: amount.toString(),
                        from: '',
                        to: address,
                        coinSymbol: coin.coin?.coin_symbol || '',
                        coinId: coin.cn_coin_id,
                        networkSymbol: 'SOL',
                      });
                    }
                  }
                }
              }
            }
          }
        } catch (error) {
          this.logger.warn(`Error parsing Solana transaction ${sig.signature}: ${error.message}`);
        }
      }
    } catch (error) {
      this.logger.error(`Error fetching Solana transactions: ${error.message}`);
    }

    return transactions;
  }

  /**
   * Lấy transactions từ EVM chains (ETH/BNB)
   */
  private async getEVMTransactions(
    address: string,
    coins: CoinNetwork[],
    hasConflict: boolean,
    networkSymbol: string,
  ): Promise<Transaction[]> {
    const transactions: Transaction[] = [];
    const apiKey = networkSymbol === 'ETH'
      ? this.configService.get<string>('ETHERSCAN_API_KEY')
      : this.configService.get<string>('BSCSCAN_API_KEY');
    const apiUrl = networkSymbol === 'ETH'
      ? 'https://api.etherscan.io/api'
      : 'https://api.bscscan.com/api';

    try {
      if (apiKey) {
        // Sử dụng Etherscan/Bscscan API
        const action = hasConflict ? 'txlist' : 'txlist';
        const startBlock = hasConflict ? 0 : 'latest';
        const endBlock = 'latest';
        const page = 1;
        const offset = hasConflict ? 10000 : 100;

        const response = await fetch(
          `${apiUrl}?module=account&action=${action}&address=${address}&startblock=${startBlock}&endblock=${endBlock}&page=${page}&offset=${offset}&sort=desc&apikey=${apiKey}`,
        );

        if (response.ok) {
          // Chỉ lấy USDT (ERC20 token), không lấy native token
          // Bỏ qua native token transfers vì chỉ cần SOL và USDT

          // Lấy ERC20 token transfers (USDT và các tokens khác)
          const tokenAction = 'tokentx';
          const tokenResponse = await fetch(
            `${apiUrl}?module=account&action=${tokenAction}&address=${address}&startblock=${startBlock}&endblock=${endBlock}&page=${page}&offset=${offset}&sort=desc&apikey=${apiKey}`,
          );

          if (tokenResponse.ok) {
            const tokenData = await tokenResponse.json();
            if (tokenData.status === '1' && tokenData.result) {
              for (const tx of tokenData.result) {
                // Tìm coin theo contract address
                const coin = coins.find((c) => 
                  c.cn_coin_mint.toLowerCase() === tx.contractAddress?.toLowerCase()
                );

                if (coin && tx.to?.toLowerCase() === address.toLowerCase() && parseFloat(tx.value) > 0) {
                  // Convert token amount (cần decimals, mặc định 18)
                  const decimals = parseInt(tx.tokenDecimal || '18');
                  const amount = ethers.formatUnits(tx.value, decimals);

                  transactions.push({
                    hash: tx.hash,
                    timestamp: parseInt(tx.timeStamp),
                    amount: amount,
                    from: tx.from,
                    to: tx.to,
                    coinSymbol: coin.coin?.coin_symbol || '',
                    coinId: coin.cn_coin_id,
                    networkSymbol: networkSymbol,
                  });
                }
              }
            }
          }
        }
      }

      // Fallback: Sử dụng RPC (chỉ cho ERC20 tokens, không dùng cho native token)
      // Với EVM chains, chỉ cần lấy USDT qua API, không cần RPC fallback cho native token
      // Vì yêu cầu chỉ lắng nghe SOL và USDT, không cần native ETH/BNB
    } catch (error) {
      this.logger.error(`Error fetching EVM transactions: ${error.message}`);
    }

    return transactions;
  }

  /**
   * Merge và lưu transactions
   */
  private async mergeAndSaveTransactions(
    cached: Transaction[],
    blockchain: Transaction[],
    networkSymbol: string,
    address: string,
  ): Promise<Transaction[]> {
    // Merge transactions, loại bỏ duplicates
    const txMap = new Map<string, Transaction>();
    for (const tx of cached) {
      txMap.set(tx.hash, tx);
    }
    for (const tx of blockchain) {
      if (!txMap.has(tx.hash)) {
        txMap.set(tx.hash, tx);
      }
    }

    const finalTransactions = Array.from(txMap.values()).sort(
      (a, b) => b.timestamp - a.timestamp,
    );

    // Lưu vào cache (Redis hoặc RAM)
    const cacheKey = `onchain_tx_${networkSymbol}_${address}`;
    
    // Luôn lưu vào RAM cache
    this.setRamCache(cacheKey, finalTransactions);

    // Thử lưu vào Redis nếu có
    if (this.redisClient) {
      try {
        await this.redisClient.setEx(
          cacheKey,
          30 * 24 * 60 * 60, // 30 ngày
          JSON.stringify(finalTransactions),
        );
      } catch (error) {
        this.logger.warn(`Redis cache write error: ${error.message}, using RAM cache only`);
        this.redisClient = null; // Đánh dấu Redis không khả dụng
      }
    }

    // Lưu vào file
    const filePath = path.join(this.storageDir, `${networkSymbol}_${address}.json`);
    try {
      let existingTransactions: Transaction[] = [];
      if (fs.existsSync(filePath)) {
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        existingTransactions = JSON.parse(fileContent);
      }

      // Merge và loại bỏ duplicates
      const fileTxMap = new Map<string, Transaction>();
      for (const tx of existingTransactions) {
        fileTxMap.set(tx.hash, tx);
      }
      for (const tx of finalTransactions) {
        if (!fileTxMap.has(tx.hash)) {
          fileTxMap.set(tx.hash, tx);
        }
      }

      const mergedTransactions = Array.from(fileTxMap.values()).sort(
        (a, b) => b.timestamp - a.timestamp,
      );

      fs.writeFileSync(filePath, JSON.stringify(mergedTransactions, null, 2));
    } catch (error) {
      this.logger.error(`File storage write error: ${error.message}`);
    }

    return finalTransactions;
  }

  /**
   * Sync với database
   */
  private async syncWithDatabase(
    transactions: Transaction[],
    tracker: ActiveWalletTracker,
  ): Promise<void> {
    for (const tx of transactions) {
      // Kiểm tra transaction đã tồn tại chưa
      const existing = await this.walletHistoryRepository.findOne({
        where: {
          wh_hash: tx.hash,
        },
      });

      if (!existing) {
        // Tìm wallet network
        const walletNetwork = await this.useWalletNetworkRepository.findOne({
          where: {
            uwn_id: tracker.uwn_id,
          },
        });

        if (walletNetwork) {
          // Tạo deposit record mới
          const depositHistory = this.walletHistoryRepository.create({
            wh_wallet_network_id: walletNetwork.uwn_id,
            wh_type: WalletHistoryType.CRYPTO,
            wh_option: WalletHistoryOption.DEPOSIT,
            wh_coins: tx.coinId,
            wh_amount: parseFloat(tx.amount),
            wh_hash: tx.hash,
            wh_status: WalletHistoryStatus.SUCCESS,
            wh_user: tracker.awt_user_id,
          });

          await this.walletHistoryRepository.save(depositHistory);
          this.logger.log(`Created deposit record for transaction ${tx.hash}`);
        }
      }
    }
  }

  /**
   * Cập nhật balance cho tất cả users
   */
  private async updateAllUserBalances(): Promise<void> {
    try {
      // Lấy tất cả user wallets
      const userWallets = await this.userWalletRepository.find({
        relations: ['coin'],
      });

      for (const userWallet of userWallets) {
        if (!userWallet.uw_wallet_coins) continue;

        const coinId = userWallet.uw_wallet_coins;

        // Tính totalDeposit
        const totalDeposit = await this.walletHistoryRepository
          .createQueryBuilder('wh')
          .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
          .where('wh.wh_coins = :coinId', { coinId })
          .andWhere('wh.wh_user = :userId', { userId: userWallet.uw_user_id })
          .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.DEPOSIT })
          .getRawOne();

        // Tính totalWithdraw
        const totalWithdraw = await this.walletHistoryRepository
          .createQueryBuilder('wh')
          .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
          .where('wh.wh_coins = :coinId', { coinId })
          .andWhere('wh.wh_user = :userId', { userId: userWallet.uw_user_id })
          .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.WITHDRAW })
          .getRawOne();

        // Tính totalSwapSend (chỉ lấy pending hoặc executed)
        const totalSwapSend = await this.swapRepository
          .createQueryBuilder('swap')
          .select('COALESCE(SUM(swap.swap_amount_send), 0)', 'total')
          .where('swap.swap_coin_send = :coinId', { coinId })
          .andWhere('swap.swap_user_id = :userId', { userId: userWallet.uw_user_id })
          .andWhere('swap.swap_status IN (:...statuses)', { 
            statuses: [SwapStatus.PENDDING, SwapStatus.EXECUTED] 
          })
          .getRawOne();

        const newBalance =
          parseFloat(totalDeposit?.total || '0') -
          parseFloat(totalWithdraw?.total || '0') -
          parseFloat(totalSwapSend?.total || '0');

        userWallet.uw_balance = newBalance;
        await this.userWalletRepository.save(userWallet);
      }

      this.logger.log('Updated balances for all users');
    } catch (error) {
      this.logger.error(`Error updating user balances: ${error.message}`, error.stack);
    }
  }
}

