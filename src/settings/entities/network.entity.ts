import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { CoinNetwork } from './coin-network.entity';

export enum NetworkStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Entity('networks')
export class Network {
  @PrimaryGeneratedColumn({ name: 'net_id' })
  net_id: number;

  @Column({ name: 'net_name', type: 'varchar', unique: true })
  net_name: string;

  @Column({ name: 'net_symbol', type: 'varchar', unique: true })
  net_symbol: string;

  @Column({ name: 'net_logo', type: 'varchar', nullable: true })
  net_logo: string;

  @Column({ name: 'net_scan', type: 'varchar', unique: true })
  net_scan: string;

  @Column({
    name: 'net_status',
    type: 'enum',
    enum: NetworkStatus,
    default: NetworkStatus.ACTIVE,
  })
  net_status: NetworkStatus;

  @OneToMany(() => CoinNetwork, (coinNetwork) => coinNetwork.network)
  coinNetworks: CoinNetwork[];
}

