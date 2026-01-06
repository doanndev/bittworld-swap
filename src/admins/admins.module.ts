import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminsService } from './admins.service';
import { AdminRole } from './entities/admin-role.entity';
import { Permission } from './entities/permission.entity';
import { RolePermission } from './entities/role-permission.entity';
import { Admin } from './entities/admin.entity';
import { AdminLog } from './entities/admin-log.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AdminRole,
      Permission,
      RolePermission,
      Admin,
      AdminLog,
    ]),
  ],
  providers: [AdminsService],
  exports: [AdminsService],
})
export class AdminsModule {}

