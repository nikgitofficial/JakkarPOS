import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { TokenCleanupService } from './token-cleanup.service';

@Global()
@Module({
  imports: [JwtModule.registerAsync({ inject: [APP_CONFIG], useFactory: (cfg: AppConfig) => ({ secret: cfg.JWT_SECRET }) })],
  controllers: [AuthController],
  providers: [AuthService, TokenService, PasswordService, TokenCleanupService],
  exports: [AuthService, TokenService, PasswordService],
})
export class AuthModule {}
