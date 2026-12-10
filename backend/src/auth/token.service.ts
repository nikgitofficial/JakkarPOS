import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import crypto from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { unauthorized } from '../common/errors';
import { ROLE_APP, type AppName, type Role } from '../common/types';

export const JWT_ISSUER = 'routevan-pos';
export interface AccessClaims { sub: string; role: Role; iat: number }

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  signAccess(id: string, role: Role, app: AppName): string {
    return this.jwt.sign(
      { role },
      {
        subject: id,
        issuer: JWT_ISSUER,
        audience: app,
        algorithm: 'HS256',
        expiresIn: (app === 'mobile' ? this.cfg.ACCESS_TOKEN_TTL : this.cfg.WEB_TOKEN_TTL) as never,
      },
    );
  }

  /**
   * HS256 only, issuer pinned, and the audience (which app the token was minted for) must match the role —
   * a token issued for the mobile app can never be replayed against the super-admin API.
   */
  verifyAccess(token: string): AccessClaims {
    try {
      const p = this.jwt.verify<{ sub?: string; role?: Role; aud?: string; iat?: number }>(token, { algorithms: ['HS256'], issuer: JWT_ISSUER });
      if (!p.sub || !p.role || !p.iat || ROLE_APP[p.role] !== p.aud) throw new Error('bad claims');
      return { sub: p.sub, role: p.role, iat: p.iat };
    } catch {
      throw unauthorized('Invalid or expired token', 'TOKEN_INVALID');
    }
  }

  newRefreshToken = () => crypto.randomBytes(48).toString('base64url');
  hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
  randomCode(len = 6) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
    return Array.from(crypto.randomBytes(len), (b) => alphabet[b % alphabet.length]).join('');
  }
}
