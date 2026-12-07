import './instrument';

import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, VersioningType, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger as PinoLogger } from 'nestjs-pino';
import helmet from 'helmet';
import { join } from 'path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(PinoLogger));
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  const storageProvider = configService.get<string>('STORAGE_PROVIDER', 'local');
  if (storageProvider === 'local') {
    app.useStaticAssets(
      join(process.cwd(), configService.get<string>('STORAGE_LOCAL_PATH', './uploads')),
      {
        prefix: '/uploads/',
      },
    );
  }

  // L'API est derriere un seul relais (Caddy) : sans cela, tous les visiteurs ont la meme
  // adresse et partagent les limites de requetes (connexion, inscription...).
  app.set('trust proxy', 1);

  const corsOrigins = (configService.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  // Si CORS_ORIGINS contient '*', on autorise toutes les origines (wildcard).
  const isWildcard = corsOrigins.includes('*');

  // En dev, on ajoute toujours les origines locales du dashboard
  const devOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
    'http://localhost:5175',
    'http://127.0.0.1:5175',
  ];
  const allOrigins = [...new Set([...corsOrigins, ...devOrigins])];

  const isProd = configService.get<string>('NODE_ENV') === 'production';

  app.enableCors({
    origin: isWildcard ? true : allOrigins.length > 0 ? allOrigins : true,
    credentials: !isWildcard,
  });

  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  if (!isProd || configService.get<string>('SWAGGER_ENABLED') === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Flash API')
      .setDescription('Backend VTC & Livraison Flash')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('docs', app, document);
  }

  // Arret propre : sur SIGTERM/SIGINT (redeploy Render, `docker stop`), Nest ferme le
  // serveur HTTP (draine les requetes en vol) puis appelle les hooks onModuleDestroy /
  // onApplicationShutdown (deconnexion Prisma, fermeture BullMQ / Redis adapter).
  app.enableShutdownHooks();

  const port = configService.get<number>('PORT') ?? 3000;
  await app.listen(port);
  const httpServer = app.getHttpServer();
  httpServer.timeout = 30_000;
  httpServer.keepAliveTimeout = 5_000;
  logger.log(`Flash backend listening on port ${port}`);
}

bootstrap();
