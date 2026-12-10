import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Principal, Role } from '../types';

export const IS_PUBLIC = 'rv:public';
export const ROLES_KEY = 'rv:roles';
export const SKIP_SUBSCRIPTION = 'rv:skip-subscription';

/** No token needed (login, register, health…). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Which role(s) may call this route. A route with neither @Public nor @Roles is refused (fail closed). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
/** USER accounts normally need a live subscription; this lets e.g. the renewal screen through. */
export const SkipSubscription = () => SetMetadata(SKIP_SUBSCRIPTION, true);

/** Strict per-IP(+email) limiter for credential endpoints (see AppThrottlerGuard). */
export const AUTH_THROTTLER = 'auth';
export const AuthThrottle = (limit: number, ttlMs = 60_000) => Throttle({ [AUTH_THROTTLER]: { limit, ttl: ttlMs } });

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): Principal => ctx.switchToHttp().getRequest().user);
