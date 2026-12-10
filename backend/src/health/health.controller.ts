import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators';
import { DatabaseService } from '../database/database.service';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  /** Liveness: the process is up. */
  @Public() @Get() live() { return { status: 'ok', uptime: Math.round(process.uptime()) }; }

  /** Readiness: the database answers (use this one for load-balancer / orchestrator checks). */
  @Public() @Get('ready')
  async ready() {
    if (!(await this.db.ping())) throw new ServiceUnavailableException('Database unavailable');
    return { status: 'ready' };
  }
}
