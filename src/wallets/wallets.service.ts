import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as bip39 from 'bip39';
import { derivePath } from 'ed25519-hd-key';
import { Keypair } from '@solana/web3.js';
import { ethers } from 'ethers';
import * as QRCode from 'qrcode';
import { UseWalletNetwork } from './entities/use-wallet-network.entity';
import { UserWallet } from './entities/user-wallet.entity';
import { WalletHistory, WalletHistoryOption, WalletHistoryType } from './entities/wallet-history.entity';
import { ActiveWalletTracker } from './entities/active-wallet-tracker.entity';
import { Coin, CoinStatus } from '../settings/entities/coin.entity';
import { Network, NetworkStatus } from '../settings/entities/network.entity';
import { CoinNetwork } from '../settings/entities/coin-network.entity';
import { Swap, SwapStatus } from '../swaps/entities/swap.entity';
import { StakingLock, StakingLockStatus } from '../staking/entities/staking-lock.entity';

@Injectable()
export class WalletsService {
  constructor(
    @InjectRepository(UseWalletNetwork)
    private readonly useWalletNetworkRepository: Repository<UseWalletNetwork>,
    @InjectRepository(UserWallet)
    private readonly userWalletRepository: Repository<UserWallet>,
    @InjectRepository(WalletHistory)
    private readonly walletHistoryRepository: Repository<WalletHistory>,
    @InjectRepository(ActiveWalletTracker)
    private readonly activeWalletTrackerRepository: Repository<ActiveWalletTracker>,
    @InjectRepository(Coin)
    private readonly coinRepository: Repository<Coin>,
    @InjectRepository(Network)
    private readonly networkRepository: Repository<Network>,
    @InjectRepository(CoinNetwork)
    private readonly coinNetworkRepository: Repository<CoinNetwork>,
    @InjectRepository(Swap)
    private readonly swapRepository: Repository<Swap>,
    @InjectRepository(StakingLock)
    private readonly stakingLockRepository: Repository<StakingLock>,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Lấy danh sách các coin có coin_status = active
   */
  async getActiveCoins(): Promise<Coin[]> {
    return await this.coinRepository.find({
      where: {
        coin_status: CoinStatus.ACTIVE,
      },
      order: {
        coin_id: 'ASC',
      },
    });
  }

  /**
   * Lấy danh sách các network có net_status = active
   */
  async getActiveNetworks(): Promise<Network[]> {
    return await this.networkRepository.find({
      where: {
        net_status: NetworkStatus.ACTIVE,
      },
      order: {
        net_id: 'ASC',
      },
    });
  }

  /**
   * Kiểm tra hoặc tạo wallet network cho user
   * @param userId - ID của user
   * @param networkParam - net_id hoặc net_symbol
   * @returns Thông tin wallet network với public_key, net_symbol và qr_code
   */
  async checkOrCreateWalletNetwork(
    userId: number,
    networkParam: string,
  ): Promise<{ public_key: string; net_symbol: string; qr_code: string }> {
    // 1. Kiểm tra network có tồn tại không (theo net_id hoặc net_symbol)
    const networkId = parseInt(networkParam, 10);
    let network: Network | null = null;

    if (!isNaN(networkId)) {
      // Nếu là số, tìm theo net_id
      network = await this.networkRepository.findOne({
        where: {
          net_id: networkId,
          net_status: NetworkStatus.ACTIVE,
        },
      });
    } else {
      // Nếu là chuỗi, tìm theo net_symbol
      network = await this.networkRepository.findOne({
        where: {
          net_symbol: networkParam.toUpperCase(),
          net_status: NetworkStatus.ACTIVE,
        },
      });
    }

    if (!network) {
      throw new NotFoundException(
        `Network with parameter '${networkParam}' not found or inactive`,
      );
    }

    // 2. Kiểm tra wallet đã tồn tại chưa
    const existingWallet = await this.useWalletNetworkRepository.findOne({
      where: {
        uwn_user_id: userId,
        uwn_network_id: network.net_id,
      },
    });

    let publicKey: string;
    let uwnId: number;
    if (existingWallet) {
      publicKey = existingWallet.uwn_public_key;
      uwnId = existingWallet.uwn_id;
    } else {
      // 3. Tạo mới wallet với HD Wallet
      // 3.1. Lấy WALLET_SEED từ .env và validate
      const walletSeed = this.configService.get<string>('WALLET_SEED');
      if (!walletSeed) {
        throw new BadRequestException('WALLET_SEED is not configured in environment variables');
      }

      if (!bip39.validateMnemonic(walletSeed)) {
        throw new BadRequestException('WALLET_SEED is not a valid mnemonic');
      }

      // 3.2. Tính toán path a, b, c từ user_id
      const a = Math.floor(userId / 100000) % 100;
      const b = Math.floor(userId / 1000) % 100;
      const c = userId % 1000;

      // 3.3. Tạo wallet tạm để lấy uwn_id
      const tempWallet = this.useWalletNetworkRepository.create({
        uwn_user_id: userId,
        uwn_network_id: network.net_id,
        uwn_end_path: 0, // Temporary value
        uwn_public_key: '', // Temporary value
      });
      const savedWallet = await this.useWalletNetworkRepository.save(tempWallet);

      // 3.4. Lấy d từ 3 số cuối của uwn_id
      const d = savedWallet.uwn_id % 1000;

      // 3.5. Generate public key/address dựa trên network symbol
      publicKey = await this.generateWalletAddress(
        walletSeed,
        network.net_symbol,
        a,
        b,
        c,
        d,
      );

      // 3.6. Cập nhật lại wallet với public_key và uwn_end_path đầy đủ
      savedWallet.uwn_public_key = publicKey;
      savedWallet.uwn_end_path = d;
      await this.useWalletNetworkRepository.save(savedWallet);
      uwnId = savedWallet.uwn_id;
    }

    // 4. Generate QR code từ public_key
    const qrCode = await QRCode.toDataURL(publicKey);

    // 5. Lưu hoặc cập nhật active_wallet_trackers
    await this.updateActiveWalletTracker(
      uwnId,
      publicKey,
      userId,
      network.net_id,
    );

    return {
      public_key: publicKey,
      net_symbol: network.net_symbol,
      qr_code: qrCode,
    };
  }

  /**
   * Lưu hoặc cập nhật active_wallet_trackers
   * @param uwnId - ID của wallet network
   * @param publicKey - Public key/address của wallet
   * @param userId - ID của user
   * @param networkId - ID của network
   */
  private async updateActiveWalletTracker(
    uwnId: number,
    publicKey: string,
    userId: number,
    networkId: number,
  ): Promise<void> {
    // Tính thời gian
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // +1 giờ

    // 1. Kiểm tra theo awt_address (public key) - ưu tiên cao nhất
    let tracker = await this.activeWalletTrackerRepository.findOne({
      where: {
        awt_address: publicKey,
      },
    });

    if (tracker) {
      // Cập nhật awt_last_accessed_at và awt_expires_at
      tracker.awt_last_accessed_at = now;
      tracker.awt_expires_at = expiresAt;
      await this.activeWalletTrackerRepository.save(tracker);
      return;
    }

    // 2. Nếu chưa có theo awt_address, kiểm tra theo uwn_id
    tracker = await this.activeWalletTrackerRepository.findOne({
      where: {
        uwn_id: uwnId,
      },
    });

    if (tracker) {
      // Cập nhật awt_last_accessed_at và awt_expires_at
      tracker.awt_last_accessed_at = now;
      tracker.awt_expires_at = expiresAt;
      await this.activeWalletTrackerRepository.save(tracker);
      return;
    }

    // 3. Nếu chưa có, tạo mới
    const newTracker = this.activeWalletTrackerRepository.create({
      uwn_id: uwnId,
      awt_last_accessed_at: now,
      awt_expires_at: expiresAt,
      awt_network_id: networkId,
      awt_user_id: userId,
      awt_address: publicKey,
    });

    await this.activeWalletTrackerRepository.save(newTracker);
  }

  /**
   * Generate wallet address/public key dựa trên network symbol
   */
  private async generateWalletAddress(
    mnemonic: string,
    netSymbol: string,
    a: number,
    b: number,
    c: number,
    d: number,
  ): Promise<string> {
    const normalizedSymbol = netSymbol.toUpperCase();

    switch (normalizedSymbol) {
      case 'SOL': {
        // Solana: m/44'/501'/0'/{a}'/{b}'/{c}'/{d}'
        const seed = await bip39.mnemonicToSeed(mnemonic);
        const derivationPath = `m/44'/501'/0'/${a}'/${b}'/${c}'/${d}'`;
        const derived = derivePath(derivationPath, seed.toString('hex'));
        const keypair = Keypair.fromSeed(derived.key);
        return keypair.publicKey.toBase58();
      }

      case 'ETH':
      case 'BNB': {
        // Ethereum & Binance Smart Chain: m/44'/60'/0'/{a}'/{b}'/{c}'/{d}'
        // BNB Smart Chain sử dụng cùng coin type với Ethereum (60)
        const derivationPath = `m/44'/60'/0'/${a}'/${b}'/${c}'/${d}'`;
        // ethers v6: HDNodeWallet.fromPhrase() creates HD wallet from mnemonic
        const hdNode = ethers.HDNodeWallet.fromPhrase(mnemonic);
        const childNode = hdNode.derivePath(derivationPath);
        // Trả về address (0x...) thay vì public key cho EVM chains
        return childNode.address;
      }

      default:
        throw new BadRequestException(
          `Unsupported network symbol: ${netSymbol}. Supported networks: SOL, ETH, BNB`,
        );
    }
  }

  /**
   * Lấy số dư coin của user
   * @param userId - ID của user
   * @param coin - coin_id hoặc coin_symbol (optional)
   * @returns Danh sách số dư coin
   */
  async getWalletBalance(userId: number, coin?: string): Promise<any[]> {
    // Nếu có coin parameter, tìm coin theo coin_id hoặc coin_symbol
    if (coin) {
      // Kiểm tra xem coin là số (coin_id) hay chuỗi (coin_symbol)
      const coinId = parseInt(coin, 10);
      let coinEntity: Coin | null = null;

      if (!isNaN(coinId)) {
        // Nếu là số, tìm theo coin_id
        coinEntity = await this.coinRepository.findOne({
          where: {
            coin_id: coinId,
            coin_status: CoinStatus.ACTIVE,
          },
        });
      } else {
        // Nếu là chuỗi, tìm theo coin_symbol
        coinEntity = await this.coinRepository.findOne({
          where: {
            coin_symbol: coin.toUpperCase(),
            coin_status: CoinStatus.ACTIVE,
          },
        });
      }

      // Nếu coin không tồn tại hoặc không active, trả về tất cả coins active
      if (!coinEntity) {
        return this.getAllActiveCoinBalances(userId);
      }

      // Đồng bộ số dư trước khi trả về
      const coinSymbol = coinEntity.coin_symbol.toUpperCase();
      if (coinSymbol === 'USDT' || coinSymbol === 'SOL') {
        // Đồng bộ số dư cho USDT và SOL
        await this.syncUsdtSolBalance(userId, coinEntity.coin_id);
      } else if (coinSymbol === 'BITT') {
        // Đồng bộ số dư cho BITT
        await this.syncBittBalance(userId, coinEntity.coin_id);
      }

      // Tìm wallet của user cho coin này
      const userWallet = await this.userWalletRepository.findOne({
        where: {
          uw_user_id: userId,
          uw_wallet_coins: coinEntity.coin_id,
        },
        relations: ['coin'],
      });

      // Nếu không có wallet, trả về balance = 0
      if (!userWallet) {
        return [
          {
            coin_id: coinEntity.coin_id,
            coin_symbol: coinEntity.coin_symbol,
            coin_name: coinEntity.coin_name,
            balance: '0',
          },
        ];
      }

      return [
        {
          coin_id: userWallet.coin?.coin_id || coinEntity.coin_id,
          coin_symbol: userWallet.coin?.coin_symbol || coinEntity.coin_symbol,
          coin_name: userWallet.coin?.coin_name || coinEntity.coin_name,
          balance: userWallet.uw_balance.toString(),
        },
      ];
    }

    // Nếu không có coin parameter, trả về tất cả coins active
    return this.getAllActiveCoinBalances(userId);
  }

  /**
   * Lấy số dư tất cả các coin active của user
   */
  private async getAllActiveCoinBalances(userId: number): Promise<any[]> {
    // Lấy tất cả coins active
    const activeCoins = await this.coinRepository.find({
      where: {
        coin_status: CoinStatus.ACTIVE,
      },
      order: {
        coin_id: 'ASC',
      },
    });

    // Lấy tất cả wallets của user
    const userWallets = await this.userWalletRepository.find({
      where: {
        uw_user_id: userId,
      },
      relations: ['coin'],
    });

    // Tạo map để dễ tìm kiếm
    const walletMap = new Map<number, UserWallet>();
    userWallets.forEach((wallet) => {
      if (wallet.uw_wallet_coins) {
        walletMap.set(wallet.uw_wallet_coins, wallet);
      }
    });

    // Trả về balance cho tất cả active coins
    return activeCoins.map((coin) => {
      const wallet = walletMap.get(coin.coin_id);
      return {
        coin_id: coin.coin_id,
        coin_symbol: coin.coin_symbol,
        coin_name: coin.coin_name,
        balance: wallet ? wallet.uw_balance.toString() : '0',
      };
    });
  }

  /**
   * Lấy lịch sử giao dịch onchain của user
   * @param userId - ID của user
   * @param coin - coin_symbol (USDT, SOL) hoặc coin_mint (token mint address)
   * @param network - network symbol (SOL, ETH, BNB)
   * @returns Danh sách lịch sử giao dịch
   */
  async getTransactionHistory(
    userId: number,
    coin: string,
    network: string,
  ): Promise<any[]> {
    // Tìm network
    const networkEntity = await this.networkRepository.findOne({
      where: {
        net_symbol: network.toUpperCase(),
        net_status: NetworkStatus.ACTIVE,
      },
    });

    if (!networkEntity) {
      throw new NotFoundException(`Network '${network}' not found or inactive`);
    }

    // Tìm coin - có thể là coin_symbol hoặc coin_mint
    let coinEntity: Coin | null = null;
    let coinNetwork: CoinNetwork | null = null;

    // Thử tìm theo coin_symbol trước
    coinEntity = await this.coinRepository.findOne({
      where: {
        coin_symbol: coin.toUpperCase(),
        coin_status: CoinStatus.ACTIVE,
      },
    });

    if (coinEntity) {
      // Tìm coin_network
      coinNetwork = await this.coinNetworkRepository.findOne({
        where: {
          cn_coin_id: coinEntity.coin_id,
          cn_network_id: networkEntity.net_id,
          cn_status: 'active' as any,
        },
        relations: ['coin'],
      });
    } else {
      // Nếu không tìm thấy theo symbol, thử tìm theo coin_mint
      coinNetwork = await this.coinNetworkRepository.findOne({
        where: {
          cn_coin_mint: coin,
          cn_network_id: networkEntity.net_id,
          cn_status: 'active' as any,
        },
        relations: ['coin'],
      });

      if (coinNetwork) {
        coinEntity = coinNetwork.coin;
      }
    }

    if (!coinEntity || !coinNetwork) {
      throw new NotFoundException(`Coin '${coin}' not found on network '${network}'`);
    }

    // Tự động xác định type dựa trên coin
    const coinSymbol = coinEntity.coin_symbol.toUpperCase();
    let type: 'deposit' | 'withdraw';
    let whOption: WalletHistoryOption;

    if (coinSymbol === 'USDT' || coinSymbol === 'SOL') {
      // USDT và SOL → type = deposit
      type = 'deposit';
      whOption = WalletHistoryOption.DEPOSIT;
    } else {
      // Token mint khác → type = withdraw
      type = 'withdraw';
      whOption = WalletHistoryOption.WITHDRAW;
    }

    // Lấy wallet network của user
    const walletNetwork = await this.useWalletNetworkRepository.findOne({
      where: {
        uwn_user_id: userId,
        uwn_network_id: networkEntity.net_id,
      },
    });

    if (!walletNetwork) {
      return []; // User chưa có wallet trên network này
    }

    // Lấy lịch sử giao dịch (sắp xếp theo thời gian tạo mới nhất)
    const histories = await this.walletHistoryRepository.find({
      where: {
        wh_user: userId,
        wh_wallet_network_id: walletNetwork.uwn_id,
        wh_coins: coinEntity.coin_id,
        wh_option: whOption,
        wh_type: WalletHistoryType.CRYPTO,
      },
      relations: ['coin', 'walletNetwork'],
      order: {
        wh_id: 'DESC', // Sắp xếp theo ID giảm dần (mới nhất trước)
      },
    });

    // Format response
    return histories.map((history) => ({
      id: history.wh_id,
      hash: history.wh_hash,
      amount: history.wh_amount.toString(),
      coin_symbol: history.coin?.coin_symbol || coinSymbol,
      coin_id: history.wh_coins,
      network_symbol: networkEntity.net_symbol,
      type: type,
      status: history.wh_status,
    }));
  }

  /**
   * Đồng bộ số dư cho USDT và SOL
   * Công thức: newBalance = totalDeposit - totalWithdraw - totalSwapSend
   */
  private async syncUsdtSolBalance(userId: number, coinId: number): Promise<void> {
    // Tính totalDeposit
    const totalDeposit = await this.walletHistoryRepository
      .createQueryBuilder('wh')
      .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
      .where('wh.wh_coins = :coinId', { coinId })
      .andWhere('wh.wh_user = :userId', { userId })
      .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.DEPOSIT })
      .getRawOne();

    // Tính totalWithdraw
    const totalWithdraw = await this.walletHistoryRepository
      .createQueryBuilder('wh')
      .select('COALESCE(SUM(wh.wh_amount), 0)', 'total')
      .where('wh.wh_coins = :coinId', { coinId })
      .andWhere('wh.wh_user = :userId', { userId })
      .andWhere('wh.wh_option = :option', { option: WalletHistoryOption.WITHDRAW })
      .getRawOne();

    // Tính totalSwapSend (chỉ lấy pending hoặc executed)
    const totalSwapSend = await this.swapRepository
      .createQueryBuilder('swap')
      .select('COALESCE(SUM(swap.swap_amount_send), 0)', 'total')
      .where('swap.swap_coin_send = :coinId', { coinId })
      .andWhere('swap.swap_user_id = :userId', { userId })
      .andWhere('swap.swap_status IN (:...statuses)', {
        statuses: [SwapStatus.PENDDING, SwapStatus.EXECUTED],
      })
      .getRawOne();

    const newBalance =
      parseFloat(totalDeposit?.total || '0') -
      parseFloat(totalWithdraw?.total || '0') -
      parseFloat(totalSwapSend?.total || '0');

    // Tìm hoặc tạo user wallet
    let userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: coinId,
      },
    });

    if (!userWallet) {
      userWallet = this.userWalletRepository.create({
        uw_user_id: userId,
        uw_wallet_coins: coinId,
        uw_balance: 0,
        uw_wallet_type: 'crypto' as any,
      });
    }

    userWallet.uw_balance = Math.max(0, newBalance);
    await this.userWalletRepository.save(userWallet);
  }

  /**
   * Đồng bộ số dư cho BITT
   * Công thức: newBalance = totalSwapReceived - totalStakingLock
   */
  private async syncBittBalance(userId: number, coinId: number): Promise<void> {
    // Tính totalSwapReceived: tổng swap_amount_received của BITT có swap_status = executed
    const totalSwapReceived = await this.swapRepository
      .createQueryBuilder('swap')
      .select('COALESCE(SUM(swap.swap_amount_received), 0)', 'total')
      .where('swap.swap_coin_received = :coinId', { coinId })
      .andWhere('swap.swap_user_id = :userId', { userId })
      .andWhere('swap.swap_status = :status', { status: SwapStatus.EXECUTED })
      .getRawOne();

    // Tính totalStakingLock: tổng sl_amount có trong staking_locks đang ở trạng thái running
    const totalStakingLock = await this.stakingLockRepository
      .createQueryBuilder('sl')
      .select('COALESCE(SUM(sl.sl_amount), 0)', 'total')
      .where('sl.sl_user_id = :userId', { userId })
      .andWhere('sl.sl_status = :status', { status: StakingLockStatus.RUNNING })
      .getRawOne();

    const newBalance =
      parseFloat(totalSwapReceived?.total || '0') -
      parseFloat(totalStakingLock?.total || '0');

    // Tìm hoặc tạo user wallet
    let userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: coinId,
      },
    });

    if (!userWallet) {
      userWallet = this.userWalletRepository.create({
        uw_user_id: userId,
        uw_wallet_coins: coinId,
        uw_balance: 0,
        uw_wallet_type: 'crypto' as any,
      });
    }

    userWallet.uw_balance = Math.max(0, newBalance);
    await this.userWalletRepository.save(userWallet);
  }
}

