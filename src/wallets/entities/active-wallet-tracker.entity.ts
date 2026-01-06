import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { UseWalletNetwork } from './use-wallet-network.entity';
import { Network } from '../../settings/entities/network.entity';
import { User } from '../../users/entities/user.entity';

@Entity('active_wallet_trackers')
export class ActiveWalletTracker {
  @PrimaryGeneratedColumn({ name: 'awt_id' })
  awt_id: number;

  @Column({ name: 'uwn_id', type: 'integer' })
  uwn_id: number;

  @Column({ name: 'awt_last_accessed_at', type: 'timestamp' })
  awt_last_accessed_at: Date;

  @Column({ name: 'awt_expires_at', type: 'timestamp' })
  awt_expires_at: Date;

  @Column({ name: 'awt_network_id', type: 'integer' })
  awt_network_id: number;

  @Column({ name: 'awt_user_id', type: 'integer' })
  awt_user_id: number;

  @Column({ name: 'awt_address', type: 'varchar', length: 255 })
  awt_address: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  created_at: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updated_at: Date;

  @ManyToOne(() => UseWalletNetwork)
  @JoinColumn({ name: 'uwn_id', referencedColumnName: 'uwn_id' })
  walletNetwork: UseWalletNetwork;

  @ManyToOne(() => Network)
  @JoinColumn({ name: 'awt_network_id', referencedColumnName: 'net_id' })
  network: Network;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'awt_user_id', referencedColumnName: 'uid' })
  user: User;
}

