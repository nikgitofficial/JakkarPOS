import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthThrottle, CurrentUser, Public, Roles, SkipSubscription } from '../common/decorators';
import { actorOf, type Principal } from '../common/types';
import { ZBody } from '../common/zod';
import { changePasswordSchema, loginSchema, logoutSchema, refreshSchema, registerSchema, type LoginDto, type RegisterDto } from './auth.dto';
import { AuthService } from './auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @AuthThrottle(10) @Post('register')
  register(@ZBody(registerSchema) b: RegisterDto) {
    return this.auth.register(b); // 201 (Nest's POST default)
  }

  @Public() @AuthThrottle(30) @HttpCode(200) @Post('login')
  login(@ZBody(loginSchema) b: LoginDto, @Req() req: Request) {
    return this.auth.login(b, req.ip ?? null);
  }

  @Public() @AuthThrottle(120) @HttpCode(200) @Post('refresh')
  refresh(@ZBody(refreshSchema) b: { refreshToken: string }) {
    return this.auth.refresh(b.refreshToken);
  }

  @Public() @AuthThrottle(60) @HttpCode(200) @Post('logout')
  logout(@ZBody(logoutSchema) b: { refreshToken?: string }) {
    return this.auth.logout(b.refreshToken);
  }

  @ApiBearerAuth() @Roles('SUPER_ADMIN') @Get('me/superadmin')
  meSuper(@CurrentUser() u: Principal) { return this.auth.me(u.id); }

  @ApiBearerAuth() @Roles('SUB_ADMIN') @Get('me/subadmin')
  meSub(@CurrentUser() u: Principal) { return this.auth.me(u.id); }

  @ApiBearerAuth() @Roles('USER') @SkipSubscription() @Get('me/mobile')
  meMobile(@CurrentUser() u: Principal) { return this.auth.me(u.id); }

  @ApiBearerAuth() @Roles('SUPER_ADMIN', 'SUB_ADMIN', 'USER') @SkipSubscription() @AuthThrottle(10) @HttpCode(200) @Post('change-password')
  changePassword(@CurrentUser() u: Principal, @ZBody(changePasswordSchema) b: { currentPassword: string; newPassword: string }) {
    return this.auth.changePassword(actorOf(u), b.currentPassword, b.newPassword);
  }
}
