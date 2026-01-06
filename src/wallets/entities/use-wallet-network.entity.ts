import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Network } from '../../settings/entities/network.entity';
import { WalletHistory } from './wallet-history.entity';

@Entity('use_wallet_networks')
export class UseWalletNetwork {
  @PrimaryGeneratedColumn({ name: 'uwn_id' })
  uwn_id: number;

  @Column({ name: 'uwn_user_id', type: 'integer' })
  uwn_user_id: number;

  @Column({ name: 'uwn_end_path', type: 'smallint' })
  uwn_end_path: number;

  @Column({ name: 'uwn_network_id', type: 'integer' })
  uwn_network_id: number;

  @Column({ name: 'uwn_public_key', type: 'varchar', unique: true })
  uwn_public_key: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'uwn_user_id', referencedColumnName: 'uid' })
  user: User;

  @ManyToOne(() => Network)
  @JoinColumn({ name: 'uwn_network_id', referencedColumnName: 'net_id' })
  network: Network;

  @OneToMany(() => WalletHistory, (walletHistory) => walletHistory.walletNetwork)
  walletHistories: WalletHistory[];
}

