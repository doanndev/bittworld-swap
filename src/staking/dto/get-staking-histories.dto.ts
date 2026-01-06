import { IsOptional, IsEnum } from 'class-validator';
import { StakingLockStatus } from '../entities/staking-lock.entity';

export class GetStakingHistoriesDto {
  @IsOptional()
  @IsEnum(StakingLockStatus)
  status?: StakingLockStatus;
}

