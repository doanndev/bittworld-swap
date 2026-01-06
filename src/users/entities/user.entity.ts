import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from 'typeorm';
import { UserLoginLog } from './user-login-log.entity';
import { Notification } from './notification.entity';
import { UserLog } from './user-log.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn({ name: 'uid' })
  uid: number;

  @Column({ name: 'uemail', type: 'varchar', unique: true })
  uemail: string;

  @Column({ name: 'uname', type: 'varchar', nullable: true })
  uname: string | null;

  @Column({ name: 'ubittuid', type: 'varchar', nullable: true })
  ubittuid: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  created_at: Date;

  @OneToMany(() => UserLoginLog, (userLoginLog) => userLoginLog.user)
  loginLogs: UserLoginLog[];

  @OneToMany(() => Notification, (notification) => notification.user)
  notifications: Notification[];

  @OneToMany(() => UserLog, (userLog) => userLog.user)
  logs: UserLog[];
}

