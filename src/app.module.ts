import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { validate } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { VehicleTypesModule } from './modules/vehicle-types/vehicle-types.module';
import { HealthModule } from './modules/health/health.module';
import { DomainEventsModule } from './modules/domain-events/domain-events.module';
import { GeolocationModule } from './modules/geolocation/geolocation.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { EventsModule } from './modules/events/events.module';
import { QueueModule } from './modules/queue/queue.module';
import { DispatchModule } from './modules/dispatch/dispatch.module';
import { TripsModule } from './modules/trips/trips.module';
import { ServiceConfigModule } from './modules/service-config/service-config.module';
import { ChatModule } from './modules/chat/chat.module';
import { DevicesModule } from './modules/devices/devices.module';
import { PushProviderModule } from './modules/providers/push/push-provider.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ChargingStationsModule } from './modules/charging-stations/charging-stations.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { AdminModule } from './modules/admin/admin.module';
import { BusinessModule } from './modules/business/business.module';
import { LegalModule } from './modules/legal/legal.module';
import { SentryGlobalFilter } from '@sentry/nestjs/setup';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        `.env.${process.env.NODE_ENV ?? 'development'}.local`,
        `.env.${process.env.NODE_ENV ?? 'development'}`,
        '.env',
      ],
      validate,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: {
          level: config.get<string>('LOG_LEVEL', 'info'),
          transport:
            config.get<string>('NODE_ENV') !== 'production'
              ? { target: 'pino-pretty', options: { colorize: true } }
              : undefined,
          autoLogging: true,
          // Les jetons de connexion ne doivent jamais apparaitre dans les logs.
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            censor: '[masque]',
          },
        },
      }),
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: Number(process.env.THROTTLE_DEFAULT_LIMIT ?? 100),
      },
      {
        name: 'auth',
        ttl: 60000,
        limit: Number(process.env.THROTTLE_AUTH_LIMIT ?? 10),
      },
    ]),
    PrismaModule,
    RedisModule,
    ServiceConfigModule,
    DomainEventsModule,
    GeolocationModule,
    PricingModule,
    EventsModule,
    QueueModule,
    DispatchModule,
    TripsModule,
    ChatModule,
    DevicesModule,
    PushProviderModule,
    NotificationsModule,
    ChargingStationsModule,
    TrackingModule,
    PaymentsModule,
    AdminModule,
    BusinessModule,
    LegalModule,
    AuthModule,
    UsersModule,
    DriversModule,
    VehicleTypesModule,
    HealthModule,
  ],
  providers: [
    // Doit etre enregistre AVANT HttpExceptionFilter (Sentry a besoin de voir
    // l'exception en premier pour la rapporter, puis delegue le traitement
    // normal ; inactif tant que SENTRY_DSN n'est pas configure, cf. instrument.ts).
    { provide: APP_FILTER, useClass: SentryGlobalFilter },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
