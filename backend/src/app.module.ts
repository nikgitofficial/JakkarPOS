import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccountsModule } from './accounts/accounts.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { AUTH_THROTTLER } from './common/decorators';
import { APP_CONFIG, ConfigModule, type AppConfig } from './config/config.module';
import { CustomersModule } from './customers/customers.module';
import { DatabaseModule } from './database/database.module';
import { FleetModule } from './fleet/fleet.module';
import { HealthModule } from './health/health.module';
import { InventoryModule } from './inventory/inventory.module';
import { MobileModule } from './mobile/mobile.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { ReportsModule } from './reports/reports.module';
import { SalesModule } from './sales/sales.module';
import { StockCardModule } from './stockcard/stockcard.module';
import { StockOnHandModule } from './stockonhand/stockonhand.module';
import { SuperAdminModule } from './superadmin/superadmin.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { TaxModule } from './tax/tax.module';
import { TrackingModule } from './tracking/tracking.module';
import { WarehousesModule } from './warehouses/warehouses.module';

@Module({
  imports: [
    ConfigModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => ({
        throttlers: [
          { name: 'default', ttl: 60_000, limit: cfg.THROTTLE_LIMIT },
          // only for routes marked @AuthThrottle(n) — login, register, refresh, change-password
          { name: AUTH_THROTTLER, ttl: 60_000, limit: 30, skipIf: (ctx) => !Reflect.getMetadata(`THROTTLER:LIMIT${AUTH_THROTTLER}`, ctx.getHandler()) },
        ],
      }),
    }),
    DatabaseModule, AuditModule, AccountsModule, InventoryModule, AuthModule,
    TaxModule, CustomersModule, SalesModule, ReportsModule,
    SuperAdminModule, CatalogModule, FleetModule, ReconciliationModule, StockCardModule, StockOnHandModule, WarehousesModule, SuppliersModule, TrackingModule, MobileModule, HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AppThrottlerGuard }, // 1st: cheap flood control
    { provide: APP_GUARD, useClass: JwtAuthGuard }, //      2nd: identity + role + account status
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('*path');
  }
}
