import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AccountsDirectory } from '../../accounts/accounts-directory.service';
import { assertUserAccess } from '../../accounts/subscription';
import { TokenService } from '../../auth/token.service';
import { IS_PUBLIC, ROLES_KEY, SKIP_SUBSCRIPTION } from '../decorators';
import { forbidden, unauthorized } from '../errors';
import type { Principal, Role } from '../types';

/**
 * Global guard. For every non-@Public route:
 *  1. a valid bearer token whose audience matches its role, and the role is one the route allows
 *  2. the account STILL exists, is approved, not disabled, and the token was not issued before a password change / disable
 *  3. a van user also needs an active parent sub-admin and a live subscription (unless @SkipSubscription)
 * Routes without @Roles are refused — new endpoints are private by default.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly directory: AccountsDirectory,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    if (!roles?.length) throw forbidden('This route is not available', 'FORBIDDEN');

    const req = ctx.switchToHttp().getRequest<Request & { user?: Principal }>();
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw unauthorized('Missing bearer token', 'TOKEN_MISSING');
    const claims = this.tokens.verifyAccess(h.slice(7).trim());
    if (!roles.includes(claims.role)) throw forbidden('This account cannot use this part of the system', 'WRONG_ROLE');

    const a = await this.directory.get(claims.sub);
    if (!a) throw unauthorized('Account no longer exists', 'TOKEN_INVALID');
    if (a.role !== claims.role) throw forbidden('Wrong account type', 'WRONG_ROLE');
    if (a.approvalStatus !== 'APPROVED') throw forbidden('Account is not approved', `ACCESS_${a.approvalStatus}`);
    if (a.accessStatus === 'DISABLED') throw forbidden('Account disabled', 'ACCESS_DISABLED');
    if (a.tokensValidAfter && claims.iat < Math.floor(new Date(a.tokensValidAfter).getTime() / 1000)) {
      throw unauthorized('Your session has ended. Please sign in again.', 'TOKEN_INVALID');
    }
    if (a.role === 'USER') {
      // a distributor that was disabled / never approved can't keep running vans
      if (a.parentId && (a.parentApproval !== 'APPROVED' || a.parentAccess === 'DISABLED')) {
        throw forbidden('Your distributor account is not active. Contact your administrator.', 'ACCESS_PARENT_DISABLED');
      }
      if (!this.reflector.getAllAndOverride<boolean>(SKIP_SUBSCRIPTION, targets)) {
        assertUserAccess({
          approval_status: a.approvalStatus, access_status: a.accessStatus, plan: a.plan,
          subscription_ends_at: a.subscriptionEndsAt,
        });
      }
    }
    const { tokensValidAfter: _t, parentApproval: _pa, parentAccess: _pc, ...rest } = a;
    req.user = { ...rest, ip: req.ip ?? null };
    return true;
  }
}
