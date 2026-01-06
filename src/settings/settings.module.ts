import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettingsService } from './settings.service';
import { Network } from './entities/network.entity';
import { Coin } from './entities/coin.entity';
import { CoinNetwork } from './entities/coin-network.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Network, Coin, CoinNetwork]),
  ],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}

