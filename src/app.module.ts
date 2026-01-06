import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseConfig } from './config/database.config';
import { appConfig } from './config/app.config';  // Import file config
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UsersModule } from './users/users.module';
import { SettingsModule } from './settings/settings.module';
import { WalletsModule } from './wallets/wallets.module';
import { SwapsModule } from './swaps/swaps.module';
import { StakingModule } from './staking/staking.module';
import { AdminsModule } from './admins/admins.module';

// Kiểm tra xem có đủ config database không (kiểm tra trực tiếp từ process.env)
const shouldConnectDatabase = (): boolean => {
  const host = process.env.DB_HOST;
  const port = process.env.DB_PORT;
  const username = process.env.DB_USERNAME;
  const password = process.env.DB_PASSWORD;
  const database = process.env.DB_DATABASE;

  return !!(
    host &&
    port &&
    username &&
    password &&
    database &&
    host.trim() !== '' &&
    username.trim() !== '' &&
    password.trim() !== '' &&
    database.trim() !== ''
  );
};

// Tạo imports động dựa trên config
const getImports = () => {
  const imports: any[] = [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    UsersModule,
    SettingsModule,
    WalletsModule,
    SwapsModule,
    StakingModule,
    AdminsModule,
  ];

  // Chỉ thêm TypeORM nếu có đủ thông tin database trong .env
  if (shouldConnectDatabase()) {
    imports.push(
      TypeOrmModule.forRootAsync({
        useFactory: (configService: ConfigService) => databaseConfig(configService),
        inject: [ConfigService],
      })
    );
    console.log('✅ Database configuration detected - TypeORM will be initialized');
  } else {
    console.log('⚠️  Database configuration not found - TypeORM will be skipped');
  }

  return imports;
};

@Module({
  imports: getImports(),
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    appConfig(consumer);  // Sử dụng cấu hình từ app.config.ts
  }
}
