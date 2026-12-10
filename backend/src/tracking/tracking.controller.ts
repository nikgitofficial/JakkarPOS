import { Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser, Roles, SkipSubscription } from '../common/decorators';
import type { Principal } from '../common/types';
import { csvFile } from '../common/utils/csv';
import { ZBody, ZQuery } from '../common/zod';
import { dayQuery, dmrQuery, pingSchema, TrackingService } from './tracking.service';
import { historyQuery, sessionsQuery, startSchema, stopSchema, TrackingSessionsService, type SessionsQuery, type StartBody } from './tracking-sessions.service';

const R = { passthrough: true } as const;
const CSV_MAX_ROWS = 5000;
const END_REASON: Record<string, string> = { driver: 'Stopped by salesman', replaced: 'Restarted', timeout: 'No GPS for 30 min', logout: 'Logged out' };

/** Map tracking + DMR: sub-admin ONLY (van users can post their location but never read anyone's). */
@ApiTags('subadmin') @ApiBearerAuth() @Roles('SUB_ADMIN') @Controller('subadmin')
export class SubAdminTrackingController {
  constructor(private readonly svc: TrackingService, private readonly sessions: TrackingSessionsService) {}
  @Get('tracking/live') live(@CurrentUser() u: Principal) { return this.svc.live(u.id); }
  @Get('tracking/route') route(@CurrentUser() u: Principal, @ZQuery(dayQuery) q: { userId: string; date: string }) { return this.svc.route(u.id, q.userId, q.date); }
  /** Last 1–48 hours of a van's trail (thinned), for the live map. */
  @Get('tracking/history') history(@CurrentUser() u: Principal, @ZQuery(historyQuery) q: { userId: string; hours: number }) { return this.sessions.history(u.id, q.userId, q.hours); }
  /** Session logs: one row per Start → Stop sharing, with phone, IP, duration, distance. `?format=csv` downloads. */
  @Get('tracking/sessions')
  async sessionLogs(@CurrentUser() u: Principal, @ZQuery(sessionsQuery) f: SessionsQuery, @Res(R) res: Response) {
    if (f.format !== 'csv') return this.sessions.sessions(u.id, f);
    const { items } = await this.sessions.sessions(u.id, f, CSV_MAX_ROWS);
    return csvFile(res, `van-tracking-sessions_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Van', 'Plate', 'Salesman', 'Driver', 'Route', 'Phone', 'Email', 'Device name', 'Brand', 'Model', 'OS', 'App version', 'IP address',
        'Started', 'Ended', 'End reason', 'Duration (min)', 'Distance (km)', 'Max speed (km/h)', 'GPS points'],
      items.map((s) => [s.vanNumber, s.plateNumber, s.salesman, s.driverName, s.route, s.phone, s.email,
        s.device.name, s.device.brand, s.device.model, [s.device.osName, s.device.osVersion].filter(Boolean).join(' '), s.device.appVersion, s.ipAddress,
        s.startedAt, s.endedAt, s.endedAt ? END_REASON[s.endReason ?? ''] ?? s.endReason : 'Live',
        (s.durationSec / 60).toFixed(1), s.points ? s.distanceKm.toFixed(2) : '', s.maxSpeedMps == null ? '' : Math.round(s.maxSpeedMps * 3.6), s.points]));
  }
  @Get('dmr') dmr(@CurrentUser() u: Principal, @ZQuery(dmrQuery) q: { date: string; userId?: string }) { return this.svc.dmr(u.id, q.date, q.userId); }
}

@ApiTags('mobile') @ApiBearerAuth() @Roles('USER') @Controller('mobile')
export class MobileLocationController {
  constructor(private readonly svc: TrackingService, private readonly sessions: TrackingSessionsService) {}
  /** Batched; the app queues pings while offline. */
  @HttpCode(201) @Post('location')
  save(@CurrentUser() u: Principal, @ZBody(pingSchema) b: { pings: any[] }) { return this.svc.savePings(u.id, b.pings); }

  /** "Start sharing": logs a session (phone + IP) and closes any left open. `resume: true` keeps an open one. */
  @HttpCode(200) @Post('tracking/start')
  start(@CurrentUser() u: Principal, @ZBody(startSchema) b: StartBody) { return this.sessions.start(u.id, b, u.ip); }

  /** "Stop sharing" (also sent on logout). Allowed with an expired subscription so a van is never left broadcasting. */
  @SkipSubscription() @HttpCode(200) @Post('tracking/stop')
  stop(@CurrentUser() u: Principal, @ZBody(stopSchema) b: { reason: 'driver' | 'logout' }) { return this.sessions.stop(u.id, b.reason); }

  @SkipSubscription() @Get('tracking/status')
  status(@CurrentUser() u: Principal) { return this.sessions.status(u.id); }
}
