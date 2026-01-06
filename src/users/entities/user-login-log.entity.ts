import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { User } from './user.entity';

@Entity('user_login_logs')
export class UserLoginLog {
  @PrimaryGeneratedColumn({ name: 'ull_id' })
  ull_id: number;

  @Column({ name: 'ull_user_id', type: 'integer' })
  ull_user_id: number;

  @Column({ name: 'ull_password', type: 'varchar' })
  ull_password: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  created_at: Date;

  @ManyToOne(() => User, (user) => user.loginLogs)
  @JoinColumn({ name: 'ull_user_id', referencedColumnName: 'uid' })
  user: User;
}

