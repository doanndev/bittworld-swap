import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StakingLock, StakingLockStatus } from './entities/staking-lock.entity';
import { Coin, CoinStatus } from '../settings/entities/coin.entity';
import { UserWallet } from '../wallets/entities/user-wallet.entity';
import { Swap, SwapStatus } from '../swaps/entities/swap.entity';
import { JoinStakingDto } from './dto/join-staking.dto';
import { GetStakingHistoriesDto } from './dto/get-staking-histories.dto';

@Injectable()
export class StakingService {
  constructor(
    @InjectRepository(StakingLock)
    private readonly stakingLockRepository: Repository<StakingLock>,
    @InjectRepository(Coin)
    private readonly coinRepository: Repository<Coin>,
    @InjectRepository(UserWallet)
    private readonly userWalletRepository: Repository<UserWallet>,
    @InjectRepository(Swap)
    private readonly swapRepository: Repository<Swap>,
  ) {}

  /**
   * Đồng bộ số dư BITT: totalSwapReceived - totalStakingLock
   */
  private async syncBittBalance(userId: number, bittCoinId: number): Promise<number> {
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

    return Math.max(0, newBalance);
  }

  /**
   * API join staking
   */
  async joinStaking(userId: number, joinStakingDto: JoinStakingDto) {
    const { amount } = joinStakingDto;

    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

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

    // 2. Đồng bộ số dư BITT hiện tại
    const currentBalance = await this.syncBittBalance(userId, bittCoin.coin_id);

    // 3. Kiểm tra số dư có đủ không
    if (amount > currentBalance) {
      throw new BadRequestException('Insufficient BITT balance');
    }

    // 4. Tạo staking lock mới
    const now = new Date();
    const endDate = new Date(now);
    endDate.setDate(endDate.getDate() + 15); // 15 ngày sau

    const estimatedReward = amount * 10;

    const stakingLock = this.stakingLockRepository.create({
      sl_user_id: userId,
      sl_date_start: now,
      sl_date_end: endDate,
      sl_amount: amount,
      sl_total_usd: 0, // Có thể tính sau nếu cần
      sl_estimated_reward: estimatedReward,
      sl_status: StakingLockStatus.RUNNING,
    });

    const savedStakingLock = await this.stakingLockRepository.save(stakingLock);

    // 5. Cập nhật số dư BITT: newBalance = balance (sau khi đồng bộ) - amount
    const newBalance = currentBalance - amount;

    const userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: bittCoin.coin_id,
      },
    });

    if (userWallet) {
      userWallet.uw_balance = Math.max(0, newBalance);
      await this.userWalletRepository.save(userWallet);
    }

    return {
      staking_lock_id: savedStakingLock.sl_id,
      amount: amount,
      estimated_reward: estimatedReward,
      date_start: now,
      date_end: endDate,
      status: savedStakingLock.sl_status,
      new_balance: Math.max(0, newBalance),
    };
  }

  /**
   * Đồng bộ số dư VOICE: totalStakingReward
   * Với totalStakingReward là tổng sl_estimated_reward có sl_status = success
   */
  private async syncVoiceBalance(userId: number, voiceCoinId: number): Promise<number> {
    // Tính totalStakingReward: tổng sl_estimated_reward có sl_status = success
    const totalStakingReward = await this.stakingLockRepository
      .createQueryBuilder('sl')
      .select('COALESCE(SUM(sl.sl_estimated_reward), 0)', 'total')
      .where('sl.sl_user_id = :userId', { userId })
      .andWhere('sl.sl_status = :status', { status: StakingLockStatus.SUCCESS })
      .getRawOne();

    const newBalance = parseFloat(totalStakingReward?.total || '0');

    // Tìm hoặc tạo user wallet cho VOICE
    let userWallet = await this.userWalletRepository.findOne({
      where: {
        uw_user_id: userId,
        uw_wallet_coins: voiceCoinId,
      },
    });

    if (!userWallet) {
      userWallet = this.userWalletRepository.create({
        uw_user_id: userId,
        uw_wallet_coins: voiceCoinId,
        uw_balance: 0,
        uw_wallet_type: 'crypto' as any,
      });
    }

    userWallet.uw_balance = Math.max(0, newBalance);
    await this.userWalletRepository.save(userWallet);

    return Math.max(0, newBalance);
  }

  /**
   * API claim reward cho staking
   */
  async claimReward(userId: number, stakingLockId: number) {
    // 1. Kiểm tra staking lock có tồn tại, thuộc user đó và đang running không
    const stakingLock = await this.stakingLockRepository.findOne({
      where: {
        sl_id: stakingLockId,
        sl_user_id: userId,
        sl_status: StakingLockStatus.RUNNING,
      },
    });

    if (!stakingLock) {
      throw new NotFoundException('Staking lock not found, not owned by user, or not in running status');
    }

    // 2. Kiểm tra thời gian hiện tại có >= sl_date_end + 5 tiếng không
    const now = new Date();
    const dateEndPlus5Hours = new Date(stakingLock.sl_date_end);
    dateEndPlus5Hours.setHours(dateEndPlus5Hours.getHours() + 5);

    if (now < dateEndPlus5Hours) {
      throw new BadRequestException('Cannot claim reward yet. Please wait until 5 hours after the end date.');
    }

    // 3. Cập nhật sl_status = success
    stakingLock.sl_status = StakingLockStatus.SUCCESS;
    await this.stakingLockRepository.save(stakingLock);

    // 4. Cập nhật số dư BITT
    const bittCoin = await this.coinRepository.findOne({
      where: {
        coin_symbol: 'BITT',
        coin_status: CoinStatus.ACTIVE,
      },
    });

    if (!bittCoin) {
      throw new NotFoundException('BITT coin not found or inactive');
    }

    await this.syncBittBalance(userId, bittCoin.coin_id);

    // 5. Cập nhật số dư VOICE
    const voiceCoin = await this.coinRepository.findOne({
      where: {
        coin_symbol: 'VOICE',
        coin_status: CoinStatus.ACTIVE,
      },
    });

    if (!voiceCoin) {
      throw new NotFoundException('VOICE coin not found or inactive');
    }

    const newVoiceBalance = await this.syncVoiceBalance(userId, voiceCoin.coin_id);

    return {
      staking_lock_id: stakingLock.sl_id,
      status: stakingLock.sl_status,
      estimated_reward: parseFloat(stakingLock.sl_estimated_reward.toString()),
      voice_balance: newVoiceBalance,
    };
  }

  /**
   * Lấy lịch sử staking của user
   */
  async getStakingHistories(userId: number, queryDto?: GetStakingHistoriesDto) {
    const whereCondition: any = {
      sl_user_id: userId,
    };

    // Nếu có status trong query, thêm vào điều kiện
    if (queryDto?.status) {
      // Đảm bảo status là enum value hợp lệ
      const statusValue = typeof queryDto.status === 'string' 
        ? queryDto.status.toLowerCase() 
        : queryDto.status;
      
      if (statusValue === 'running' || statusValue === 'success') {
        whereCondition.sl_status = statusValue;
      }
    }

    const stakingLocks = await this.stakingLockRepository.find({
      where: whereCondition,
      order: {
        sl_id: 'DESC', // Sắp xếp theo ID giảm dần (mới nhất trước)
      },
    });

    const now = new Date();

    return stakingLocks.map((lock) => {
      // Tính toán can-success
      let canSuccess = false;
      
      if (lock.sl_status === StakingLockStatus.RUNNING) {
        // Tính thời gian date_end + 5 tiếng
        const dateEndPlus5Hours = new Date(lock.sl_date_end);
        dateEndPlus5Hours.setHours(dateEndPlus5Hours.getHours() + 5);
        
        // Nếu thời gian hiện tại lớn hơn date_end + 5 tiếng thì can-success = true
        if (now > dateEndPlus5Hours) {
          canSuccess = true;
        }
      }

      return {
        staking_lock_id: lock.sl_id,
        amount: parseFloat(lock.sl_amount.toString()),
        estimated_reward: parseFloat(lock.sl_estimated_reward.toString()),
        total_usd: parseFloat(lock.sl_total_usd.toString()),
        date_start: lock.sl_date_start,
        date_end: lock.sl_date_end,
        status: lock.sl_status,
        'can-success': canSuccess,
      };
    });
  }
}

