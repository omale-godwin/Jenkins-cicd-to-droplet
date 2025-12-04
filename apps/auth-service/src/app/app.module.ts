import { ApolloDriver, ApolloDriverConfig } from "@nestjs/apollo";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_PIPE } from "@nestjs/core";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { GraphQLModule } from "@nestjs/graphql";
import { JwtModule } from "@nestjs/jwt";
import { MongooseModule } from "@nestjs/mongoose";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { join } from "path";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthResolver } from "./graphql/resolvers";
import { 
  UserSchema, 
  AuthSessionSchema, 
  PasswordResetSchema, 
  NotificationSchema, 
  EmailLogSchema 
} from "./schemas";
import { AuthWebhookController } from "./controllers";
import { RpcController } from "./controllers/rpc.controller";
import { AuthService } from "./services/auth.service";
import { EmailService } from "./services/email.service";
import { NotificationService } from "./services/notification.service";
import { SearchService } from "./services/search.service";
import { WebhookService } from "./services/webhook.service";

const graphqlPath = process.env.PREFIX  
  ? `/${process.env.PREFIX || ""}/graphql` 
  : "/graphql";  

@Module({
  imports: [
    // Load env from workspace root and service-specific path when running via Nx
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['apps/auth-service/.env', '.env'] }),
    ClientsModule.registerAsync([
      {
        name: "RABBITMQ_SERVICE",
        imports: [ConfigModule],
        useFactory: async (configService: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: (process.env.RABBITMQ_URLS
              ? process.env.RABBITMQ_URLS.split(',').map((s) => s.trim()).filter(Boolean)
              : [
                  `amqp://${process.env.RABBITMQ_USER}:${process.env.RABBITMQ_PASSWORD}@${process.env.RABBITMQ_HOST}:${process.env.RABBITMQ_PORT}`
                ]),
            // Use the dedicated auth-service queue to match publishers
            queue: configService.get('AUTH_RABBITMQ_QUEUE', 'auth_service_queue'),
            queueOptions: (process.env.RABBITMQ_LAZY_QUEUES === 'true'
              ? { durable: true, arguments: { 'x-queue-mode': 'lazy' } }
              : { durable: true }),
            persistent: true,
            connectionInitOptions: {
              wait: true,
              timeout: 30000,
            },
            socketOptions: {
              heartbeatIntervalInSeconds: Number(process.env.RABBITMQ_HEARTBEAT_SECS) || 15,
              reconnectTimeInSeconds: Number(process.env.RABBITMQ_RECONNECT_SECS) || 5,
            },
            logger: {
              log: (message) => console.log('RabbitMQ Connection Log:', message),
              error: (message) => console.error('RabbitMQ Connection Error:', message),
              warn: (message) => console.warn('RabbitMQ Connection Warning:', message),
            },
          },
        }),
        inject: [ConfigService],
      },
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: process.env.JWT_SECRET,
        signOptions: { expiresIn: "24h" },
      }),
      inject: [ConfigService],
    }), 
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        return {
          uri: process.env.MONGO_CONNECTION_URI,
        };
      },
      inject: [ConfigService],
    }),
    MongooseModule.forFeature([
      { name: 'User', schema: UserSchema },
      { name: 'AuthSession', schema: AuthSessionSchema },
      { name: 'PasswordReset', schema: PasswordResetSchema },
      { name: 'Notification', schema: NotificationSchema },
      { name: 'EmailLog', schema: EmailLogSchema },
    ]),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), "src/schema.gql"),
      path: graphqlPath,
      playground: true,
      debug: true,
      introspection: true,
      context: ({ req, res }: { req: Request; res: Response }) => ({ req, res }),
    }),
  ],
  controllers: [AppController, AuthWebhookController, RpcController],
  providers: [
    AppService,
    AuthResolver,
    AuthService,
    EmailService,
    NotificationService,
    SearchService,
    WebhookService,
    {
      provide: APP_PIPE,
      useClass: ValidationPipe,
    },
  ],
})
export class AppModule {}