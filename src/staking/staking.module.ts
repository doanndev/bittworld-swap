import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StakingService } from './staking.service';
import { StakingController } from './staking.controller';
import { StakingLock } from './entities/staking-lock.entity';
import { Coin } from '../settings/entities/coin.entity';
import { UserWallet } from '../wallets/entities/user-wallet.entity';
import { Swap } from '../swaps/entities/swap.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([StakingLock, Coin, UserWallet, Swap]),
  ],
  controllers: [StakingController],
  providers: [StakingService],
  exports: [StakingService],
})
export class StakingModule {}

