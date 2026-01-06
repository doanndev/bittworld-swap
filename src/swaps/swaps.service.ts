import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Swap, SwapStatus } from './entities/swap.entity';
import { Coin, CoinStatus } from '../settings/entities/coin.entity';
import { UserWallet } from '../wallets/entities/user-wallet.entity';
import { StakingLock, StakingLockStatus } from '../staking/entities/staking-lock.entity';
import { WalletHistory, WalletHistoryOption } from '../wallets/entities/wallet-history.entity';
import { BuySwapDto } from './dto/buy-swap.dto';

@Injectable()
export class SwapsService {
  private solPriceCache: { price: number; timestamp: number } | null = null;
  private readonly CACHE_TTL = 15 * 1000; // 15 giây (milliseconds)

  constructor(
    @InjectRepository(Swap)
    private readonly swapRepository: Repository<Swap>,
    @InjectRepository(Coin)
    private readonly coinRepository: Repository<Coin>,
    @InjectRepository(UserWallet)
    private readonly userWalletRepository: Repository<UserWallet>,
    @InjectRepository(StakingLock)
    private readonly stakingLockRepository: Repository<StakingLock>,
    @InjectRepository(WalletHistory)
    private readonly walletHistoryRepository: Repository<WalletHistory>,
  ) {}

  /**
   * Lấy giá SOL hiện tại tính bằng USDT (có cache 15 giây)
   */
  private async getSolPriceInUsdt(): Promise<number> {
    const now = Date.now();

    // Kiểm tra cache
    if (
      this.solPriceCache &&
      now - this.solPriceCache.timestamp < this.CACHE_TTL
    ) {
      return this.solPriceCache.price;
    }

    try {
      // Sử dụng CoinGecko API để lấy giá SOL/USDT
      const response = await fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usdt',
      );
      const data = await response.json();
      if (data.solana && data.solana.usdt) {
        const price = data.solana.usdt;
        // Lưu vào cache
        this.solPriceCache = {
          price,
          timestamp: now,
        };
        return price;
      }
      throw new Error('Unable to fetch SOL price');
    } catch (error) {
      // Nếu có cache cũ, sử dụng cache cũ
      if (this.solPriceCache) {
        return this.solPriceCache.price;
      }
      // Fallback giá mặc định nếu API không khả dụng và không có cache
      // Giá SOL thường dao động quanh $100-200, sử dụng $150 làm giá mặc định
      const fallbackPrice = 150;
      this.solPriceCache = {
        price: fallbackPrice,
        timestamp: now,
      };
      return fallbackPrice;
    }
  }

  /**
   * Tìm coin theo coin_id hoặc coin_symbol
   */
  private async findCoin(coinParam: string): Promise<Coin | null> {
    const coinId = parseInt(coinParam, 10);
    if (!isNaN(coinId)) {
      return await this.coinRepository.findOne({
        where: {
          coin_id: coinId,
          coin_status: CoinStatus.ACTIVE,
        },
      });
    } else {
      return await this.coinRepository.findOne({
        where: {
          coin_symbol: coinParam.toUpperCase(),
          coin_status: CoinStatus.ACTIVE,
        },
      });
    }
  }

  /**
   * Cập nhật số dư của coin_send (tính lại từ lịch sử giống như onchain monitor)
   */
  private async updateCoinSendBalance(
    userId: number,
    coinId: number,
  ): Promise<void> {
    // Tìm hoặc tạo user wallet cho coin này
    let userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: coinId,
      },
    });

    if (!userWallet) {
      // Tạo mới wallet nếu chưa có
      userWallet = this.userWalletRepository.create({
        uw_user_id: userId,
        uw_wallet_coins: coinId,
        uw_balance: 0,
        uw_wallet_type: 'crypto' as any,
      });
    }

    // Tính lại số dư từ lịch sử (giống như onchain monitor)
    // Công thức: totalDeposit - totalWithdraw + totalSwapSend
    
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

    userWallet.uw_balance = newBalance;
    await this.userWalletRepository.save(userWallet);
  }

  /**
   * Cập nhật số dư BITT: totalSwapReceived - totalStakingLock
   */
  private async updateBittBalance(userId: number, bittCoinId: number): Promise<void> {
    // Tính totalSwapReceived: tổng swap_amount_received của BITT có swap_status = executed
    const totalSwapReceived = await this.swapRepository
      .createQueryBuilder('swap')
      .select('COALESCE(SUM(swap.swap_amount_received), 0)', 'total')
      .where('swap.swap_coin_received = :coinId', { coinId: bittCoinId })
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

    // Tìm hoặc tạo user wallet cho BITT
    let userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: bittCoinId,
      },
    });

    if (!userWallet) {
      userWallet = this.userWalletRepository.create({
        uw_user_id: userId,
        uw_wallet_coins: bittCoinId,
        uw_balance: 0,
        uw_wallet_type: 'crypto' as any,
      });
    }

    userWallet.uw_balance = Math.max(0, newBalance);
    await this.userWalletRepository.save(userWallet);
  }

  /**
   * API mua BITT bằng SOL hoặc USDT
   */
  async buySwap(userId: number, buySwapDto: BuySwapDto) {
    const { coin_send, amount_send } = buySwapDto;

    // 1. Kiểm tra BITT coin có tồn tại và active không
    const bittCoin = await this.coinRepository.findOne({
      where: {
        coin_symbol: 'BITT',
        coin_status: CoinStatus.ACTIVE,
      },
    });

    if (!bittCoin) {
      throw new NotFoundException('BITT coin not found or inactive');
    }

    // 2. Kiểm tra coin_send có phải là SOL hoặc USDT không
    const coinSend = await this.findCoin(coin_send);
    if (!coinSend) {
      throw new NotFoundException(`Coin '${coin_send}' not found or inactive`);
    }

    const coinSymbol = coinSend.coin_symbol.toUpperCase();
    if (coinSymbol !== 'SOL' && coinSymbol !== 'USDT') {
      throw new BadRequestException('coin_send must be SOL or USDT');
    }

    // 3. Kiểm tra số dư của user có đủ không
    const userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: coinSend.coin_id,
      },
    });

    const currentBalance = userWallet
      ? parseFloat(userWallet.uw_balance.toString() || '0')
      : 0;

    if (currentBalance < amount_send) {
      throw new BadRequestException('Insufficient balance');
    }

    // 4. Tính toán tỉ lệ swap
    let swapRate: number;
    let swapAmountReceived: number;
    let swapTotalUsd: number;

    if (coinSymbol === 'USDT') {
      // 1 BITT = 0.0005 USDT
      swapRate = 0.0005;
      swapAmountReceived = amount_send / swapRate; // Số BITT nhận được
      swapTotalUsd = amount_send; // Tổng giá trị USD
    } else {
      // SOL: quy đổi giá SOL hiện tại ra USDT và quy đổi với tỉ lệ tương ứng
      const solPriceInUsdt = await this.getSolPriceInUsdt();
      const amountInUsdt = amount_send * solPriceInUsdt;
      swapRate = 0.0005; // 1 BITT = 0.0005 USDT
      swapAmountReceived = amountInUsdt / swapRate; // Số BITT nhận được
      swapTotalUsd = amountInUsdt; // Tổng giá trị USD
    }

    // 5. Tạo swap record
    const swap = this.swapRepository.create({
      swap_user_id: userId,
      swap_coin_send: coinSend.coin_id,
      swap_coin_received: bittCoin.coin_id,
      swap_coin_symbol_send: coinSend.coin_symbol,
      swap_coin_symbol_received: bittCoin.coin_symbol,
      swap_rate: swapRate,
      swap_total_usd: swapTotalUsd,
      swap_amount_send: amount_send,
      swap_amount_received: swapAmountReceived,
      swap_status: SwapStatus.EXECUTED,
    });

    const savedSwap = await this.swapRepository.save(swap);

    // 6. Cập nhật số dư của coin_send (tính lại từ lịch sử)
    await this.updateCoinSendBalance(userId, coinSend.coin_id);

    // 7. Cập nhật số dư BITT
    await this.updateBittBalance(userId, bittCoin.coin_id);

    return {
      swap_id: savedSwap.swap_id,
      coin_send: coinSend.coin_symbol,
      amount_send: amount_send,
      coin_received: bittCoin.coin_symbol,
      amount_received: swapAmountReceived,
      rate: swapRate,
      total_usd: swapTotalUsd,
      status: savedSwap.swap_status,
    };
  }

  /**
   * Lấy lịch sử swaps của user
   */
  async getSwapHistories(userId: number) {
    const swaps = await this.swapRepository.find({
      where: {
        swap_user_id: userId,
      },
      order: {
        swap_id: 'DESC', // Sắp xếp theo ID giảm dần (mới nhất trước)
      },
      relations: ['coinSend', 'coinReceived'],
    });

    return swaps.map((swap) => ({
      swap_id: swap.swap_id,
      coin_send: swap.swap_coin_symbol_send,
      coin_send_id: swap.swap_coin_send,
      coin_received: swap.swap_coin_symbol_received,
      coin_received_id: swap.swap_coin_received,
      amount_send: parseFloat(swap.swap_amount_send.toString()),
      amount_received: parseFloat(swap.swap_amount_received.toString()),
      rate: parseFloat(swap.swap_rate.toString()),
      total_usd: parseFloat(swap.swap_total_usd.toString()),
      status: swap.swap_status,
      message: swap.swap_message || null,
    }));
  }
}

