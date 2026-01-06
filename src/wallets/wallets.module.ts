import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { WalletsService } from './wallets.service';
import { WalletsController } from './wallets.controller';
import { OnchainMonitorService } from './onchain-monitor.service';
import { UseWalletNetwork } from './entities/use-wallet-network.entity';
import { UserWallet } from './entities/user-wallet.entity';
import { WalletHistory } from './entities/wallet-history.entity';
import { ActiveWalletTracker } from './entities/active-wallet-tracker.entity';
import { Coin } from '../settings/entities/coin.entity';
import { Network } from '../settings/entities/network.entity';
import { CoinNetwork } from '../settings/entities/coin-network.entity';
import { Swap } from '../swaps/entities/swap.entity';
import { StakingLock } from '../staking/entities/staking-lock.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UseWalletNetwork,
      UserWallet,
      WalletHistory,
      ActiveWalletTracker,
      Coin,
      Network,
      CoinNetwork,
      Swap,
      StakingLock,
    ]),
    ConfigModule,
  ],
  controllers: [WalletsController],
  providers: [WalletsService, OnchainMonitorService],
  exports: [WalletsService, OnchainMonitorService],
})
export class WalletsModule {}

