import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Coin } from '../../settings/entities/coin.entity';

export enum WalletType {
  NATIONAL = 'national',
  CRYPTO = 'crypto',
}

@Entity('user_wallets')
export class UserWallet {
  @PrimaryGeneratedColumn({ name: 'uw_id' })
  uw_id: number;

  @Column({ name: 'uw_user_id', type: 'integer' })
  uw_user_id: number;

  @Column({
    name: 'uw_wallet_type',
    type: 'enum',
    enum: WalletType,
  })
  uw_wallet_type: WalletType;

  @Column({ name: 'uw_wallet_coins', type: 'integer', nullable: true })
  uw_wallet_coins: number;

  @Column({ name: 'uw_balance', type: 'decimal', default: 0, precision: 18, scale: 8 })
  uw_balance: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'uw_user_id', referencedColumnName: 'uid' })
  user: User;

  @ManyToOne(() => Coin, { nullable: true })
  @JoinColumn({ name: 'uw_wallet_coins', referencedColumnName: 'coin_id' })
  coin: Coin;
}

