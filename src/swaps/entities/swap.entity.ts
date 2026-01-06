import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Coin } from '../../settings/entities/coin.entity';

export enum SwapStatus {
  PENDDING = 'pendding',
  EXECUTED = 'executed',
  FAILED = 'failed',
}

@Entity('swaps')
export class Swap {
  @PrimaryGeneratedColumn({ name: 'swap_id' })
  swap_id: number;

  @Column({ name: 'swap_user_id', type: 'integer' })
  swap_user_id: number;

  @Column({ name: 'swap_coin_send', type: 'integer' })
  swap_coin_send: number;

  @Column({ name: 'swap_coin_received', type: 'integer' })
  swap_coin_received: number;

  @Column({ name: 'swap_coin_symbol_send', type: 'varchar' })
  swap_coin_symbol_send: string;

  @Column({ name: 'swap_coin_symbol_received', type: 'varchar' })
  swap_coin_symbol_received: string;

  @Column({ name: 'swap_rate', type: 'decimal', precision: 18, scale: 8 })
  swap_rate: number;

  @Column({ name: 'swap_total_usd', type: 'decimal', precision: 18, scale: 8 })
  swap_total_usd: number;

  @Column({ name: 'swap_amount_send', type: 'decimal', precision: 18, scale: 8 })
  swap_amount_send: number;

  @Column({ name: 'swap_amount_received', type: 'decimal', precision: 18, scale: 8 })
  swap_amount_received: number;

  @Column({
    name: 'swap_status',
    type: 'enum',
    enum: SwapStatus,
  })
  swap_status: SwapStatus;

  @Column({ name: 'swap_message', type: 'varchar', nullable: true })
  swap_message: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'swap_user_id', referencedColumnName: 'uid' })
  user: User;

  @ManyToOne(() => Coin)
  @JoinColumn({ name: 'swap_coin_send', referencedColumnName: 'coin_id' })
  coinSend: Coin;

  @ManyToOne(() => Coin)
  @JoinColumn({ name: 'swap_coin_received', referencedColumnName: 'coin_id' })
  coinReceived: Coin;
}

