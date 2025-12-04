import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app/app.module";
import { MicroserviceOptions, Transport, ClientProxy } from "@nestjs/microservices";


async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  console.log(process.env.MONGO_CONNECTION_URI);

  const credentials = process.env.CORS_CREDENTIALS === 'true';
  const corsEnv = (process.env.CORS_ALLOWED_ORIGINS || '').trim();
  const allowAll = corsEnv === '*';
  const allowed = allowAll
    ? []
    : corsEnv.split(',').map((s) => s.trim()).filter(Boolean);

  app.enableCors({
    origin: allowAll
      ? (credentials
          // Echo request origin when using credentials with wildcard
          ? (origin, cb) => cb(null, origin || true)
          // No credentials: allow all origins
          : true)
      : ((origin, cb) => {
          if (!origin) return cb(null, true);
          if (allowed.includes(origin)) return cb(null, true);
          return cb(new Error('CORS blocked'), false);
        }),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'X-Requested-With'],
    exposedHeaders: ['Content-Length', 'Content-Type'],
    credentials,
    maxAge: 86400,
  });

  const rmqUrls = (process.env.RABBITMQ_URLS
    ? process.env.RABBITMQ_URLS.split(',').map((s) => s.trim()).filter(Boolean)
    : [
        `amqp://${process.env.RABBITMQ_USER}:${process.env.RABBITMQ_PASSWORD}@${process.env.RABBITMQ_HOST}:${process.env.RABBITMQ_PORT}`
      ]);
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.RMQ,
    options: {
      urls: rmqUrls,
      queue: configService.get('CLIENT_RABBITMQ_QUEUE', 'client_service_queue'),
      queueOptions: (process.env.RABBITMQ_LAZY_QUEUES === 'true'
        ? { durable: true, arguments: { 'x-queue-mode': 'lazy' } }
        : { durable: true }),
      noAck: false,
      prefetchCount: Number(process.env.RMQ_PREFETCH || process.env.RABBITMQ_PREFETCH || 20),
      socketOptions: {
        heartbeatIntervalInSeconds: Number(process.env.RABBITMQ_HEARTBEAT_SECS) || 30,
        reconnectTimeInSeconds: Number(process.env.RABBITMQ_RECONNECT_SECS) || 5,
      },
    },
  });

  await app.startAllMicroservices();
  app.setGlobalPrefix(process.env.PREFIX || "");
  const rabbitClient: ClientProxy = app.get('RABBITMQ_SERVICE');
  const rabbitAuth: ClientProxy = app.get('AUTH_RABBITMQ_SERVICE');
  const rabbitAdmin: ClientProxy = app.get('ADMIN_RABBITMQ_SERVICE');
  try { await rabbitClient.connect(); } catch {}
  try { await rabbitAuth.connect(); } catch {}
  try { await rabbitAdmin.connect(); } catch {}
  const port = process.env.PORT || 5066;
  await app.listen(port, '0.0.0.0');
  console.log(`🚀 Application is running on: http://0.0.0.0:${port}`);
}
bootstrap();

    