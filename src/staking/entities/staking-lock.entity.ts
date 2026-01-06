import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum StakingLockStatus {
  RUNNING = 'running',
  SUCCESS = 'success',
}

@Entity('staking_locks')
export class StakingLock {
  @PrimaryGeneratedColumn({ name: 'sl_id' })
  sl_id: number;

  @Column({ name: 'sl_user_id', type: 'integer' })
  sl_user_id: number;

  @Column({ name: 'sl_date_start', type: 'timestamp' })
  sl_date_start: Date;

  @Column({ name: 'sl_date_end', type: 'timestamp' })
  sl_date_end: Date;

  @Column({ name: 'sl_amount', type: 'decimal', precision: 18, scale: 8 })
  sl_amount: number;

  @Column({ name: 'sl_total_usd', type: 'decimal', precision: 18, scale: 8 })
  sl_total_usd: number;

  @Column({ name: 'sl_estimated_reward', type: 'decimal', precision: 18, scale: 8 })
  sl_estimated_reward: number;

  @Column({
    name: 'sl_status',
    type: 'enum',
    enum: StakingLockStatus,
  })
  sl_status: StakingLockStatus;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'sl_user_id', referencedColumnName: 'uid' })
  user: User;
}

