import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { UseWalletNetwork } from './use-wallet-network.entity';
import { Coin } from '../../settings/entities/coin.entity';
import { User } from '../../users/entities/user.entity';

export enum WalletHistoryType {
  NATIONAL = 'national',
  CRYPTO = 'crypto',
}

export enum WalletHistoryOption {
  ADMIN_DEPOSIT = 'admin-deposit',
  DEPOSIT = 'deposit',
  WITHDRAW = 'withdraw',
}

export enum WalletHistoryStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  CANCEL = 'cancel',
  CHECKED = 'checked',
}

@Entity('wallet_histories')
export class WalletHistory {
  @PrimaryGeneratedColumn({ name: 'wh_id' })
  wh_id: number;

  @Column({ name: 'wh_wallet_network_id', type: 'integer', nullable: true })
  wh_wallet_network_id: number;

  @Column({
    name: 'wh_type',
    type: 'enum',
    enum: WalletHistoryType,
  })
  wh_type: WalletHistoryType;

  @Column({
    name: 'wh_option',
    type: 'enum',
    enum: WalletHistoryOption,
  })
  wh_option: WalletHistoryOption;

  @Column({ name: 'wh_coins', type: 'integer', nullable: true })
  wh_coins: number;

  @Column({ name: 'wh_amount', type: 'decimal', precision: 18, scale: 8 })
  wh_amount: number;

  @Column({ name: 'wh_hash', type: 'varchar', nullable: true })
  wh_hash: string;

  @Column({ name: 'wh_image_verify', type: 'varchar', nullable: true })
  wh_image_verify: string;

  @Column({
    name: 'wh_status',
    type: 'enum',
    enum: WalletHistoryStatus,
  })
  wh_status: WalletHistoryStatus;

  @Column({ name: 'wh_node', type: 'varchar', nullable: true })
  wh_node: string;

  @Column({ name: 'wh_user', type: 'integer', nullable: true })
  wh_user: number;

  @ManyToOne(() => UseWalletNetwork, { nullable: true })
  @JoinColumn({ name: 'wh_wallet_network_id', referencedColumnName: 'uwn_id' })
  walletNetwork: UseWalletNetwork;

  @ManyToOne(() => Coin, { nullable: true })
  @JoinColumn({ name: 'wh_coins', referencedColumnName: 'coin_id' })
  coin: Coin;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'wh_user', referencedColumnName: 'uid' })
  user: User;
}

