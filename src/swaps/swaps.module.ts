import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SwapsService } from './swaps.service';
import { SwapsController } from './swaps.controller';
import { Swap } from './entities/swap.entity';
import { Coin } from '../settings/entities/coin.entity';
import { UserWallet } from '../wallets/entities/user-wallet.entity';
import { StakingLock } from '../staking/entities/staking-lock.entity';
import { WalletHistory } from '../wallets/entities/wallet-history.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Swap, Coin, UserWallet, StakingLock, WalletHistory]),
  ],
  controllers: [SwapsController],
  providers: [SwapsService],
  exports: [SwapsService],
})
export class SwapsModule {}

