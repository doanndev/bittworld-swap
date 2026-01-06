import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { RolePermission } from './role-permission.entity';
import { Admin } from './admin.entity';

export enum AdminRoleStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Entity('admin_roles')
export class AdminRole {
  @PrimaryGeneratedColumn({ name: 'role_id' })
  role_id: number;

  @Column({ name: 'role_name', type: 'varchar', length: 100, unique: true })
  role_name: string;

  @Column({ name: 'role_description', type: 'text', nullable: true })
  role_description: string;

  @Column({
    name: 'role_status',
    type: 'enum',
    enum: AdminRoleStatus,
    default: AdminRoleStatus.ACTIVE,
  })
  role_status: AdminRoleStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  created_at: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updated_at: Date;

  @OneToMany(() => RolePermission, (rolePermission) => rolePermission.role)
  rolePermissions: RolePermission[];

  @OneToMany(() => Admin, (admin) => admin.role)
  admins: Admin[];
}

