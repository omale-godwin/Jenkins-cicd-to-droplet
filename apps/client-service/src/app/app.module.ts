import { ApolloDriver, ApolloDriverConfig } from "@nestjs/apollo";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { GraphQLModule } from "@nestjs/graphql";
import { JwtModule } from "@nestjs/jwt";
import { MongooseModule } from "@nestjs/mongoose";
import { ClientsModule, Transport } from "@nestjs/microservices";
import { join } from "path";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import resolvers from "./graphql/resolvers";
import { schemas } from "./db/schemas";
import { services } from "./services";
import { PassportModule } from "@nestjs/passport";
import { controllers } from "../app/controller/index"

const graphqlPath = process.env.PREFIX  
  ? `/${process.env.PREFIX || ""}/graphql` 
  : "/graphql";  

@Module({
  imports: [
    ConfigModule.forRoot(),
    // RabbitMQ Microservice Configuration - IMPROVED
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
            queue: configService.get('CLIENT_RABBITMQ_QUEUE', 'client_service_queue'),
            queueOptions: (process.env.RABBITMQ_LAZY_QUEUES === 'true'
              ? { durable: true, arguments: { 'x-queue-mode': 'lazy' } }
              : { durable: true }),
            persistent: true,
            connectionInitOptions: {
              wait: true,
              timeout: 30000,
            },
            socketOptions: {
              heartbeatIntervalInSeconds: Number(process.env.RABBITMQ_HEARTBEAT_SECS) || 30,
              reconnectTimeInSeconds: Number(process.env.RABBITMQ_RECONNECT_SECS) || 5,
            },
          },
        }),
        inject: [ConfigService],
      },
      {
        name: "AUTH_RABBITMQ_SERVICE",
        imports: [ConfigModule],
        useFactory: async (configService: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: (process.env.RABBITMQ_URLS
              ? process.env.RABBITMQ_URLS.split(',').map((s) => s.trim()).filter(Boolean)
              : [
                  `amqp://${process.env.RABBITMQ_USER}:${process.env.RABBITMQ_PASSWORD}@${process.env.RABBITMQ_HOST}:${process.env.RABBITMQ_PORT}`
                ]),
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
              heartbeatIntervalInSeconds: Number(process.env.RABBITMQ_HEARTBEAT_SECS) || 30,
              reconnectTimeInSeconds: Number(process.env.RABBITMQ_RECONNECT_SECS) || 5,
            },
          },
        }),
        inject: [ConfigService],
      },
      {
        name: "ADMIN_RABBITMQ_SERVICE",
        imports: [ConfigModule],
        useFactory: async (configService: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: (process.env.RABBITMQ_URLS
              ? process.env.RABBITMQ_URLS.split(',').map((s) => s.trim()).filter(Boolean)
              : [
                  `amqp://${process.env.RABBITMQ_USER}:${process.env.RABBITMQ_PASSWORD}@${process.env.RABBITMQ_HOST}:${process.env.RABBITMQ_PORT}`
                ]),
            queue: configService.get('ADMIN_RABBITMQ_QUEUE', 'admin_service_queue'),
            queueOptions: (process.env.RABBITMQ_LAZY_QUEUES === 'true'
              ? { durable: true, arguments: { 'x-queue-mode': 'lazy' } }
              : { durable: true }),
            persistent: true,
            connectionInitOptions: {
              wait: true,
              timeout: 30000,
            },
            socketOptions: {
              heartbeatIntervalInSeconds: Number(process.env.RABBITMQ_HEARTBEAT_SECS) || 30,
              reconnectTimeInSeconds: Number(process.env.RABBITMQ_RECONNECT_SECS) || 5,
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
        signOptions: { expiresIn: "60s" },
      }),
      inject: [ConfigService],
    }), 
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        console.log(
          "MONGO_CONNECTION_URI",  
         process.env.MONGO_CONNECTION_URI
        );
        return {
          uri: process.env.MONGO_CONNECTION_URI,
        };
      },
      inject: [ConfigService],
    }),
    MongooseModule.forFeature(schemas),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), "src/schema.gql"),
      path: graphqlPath,
      playground: true,
      debug: true,
      introspection: true,
      context: ({ req, res }: { req: Request; res: Response }) => ({ req, res }),
    }),
    PassportModule.register({ defaultStrategy: "jwt" }),
  ],
  controllers: [AppController, ...controllers],
  providers: [AppService, ...resolvers, ...services],
})
export class AppModule {}