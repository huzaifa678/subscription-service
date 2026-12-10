import 'dotenv/config';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GraphQLModule } from '@nestjs/graphql';
import { join } from 'path';
import { SubscriptionModule } from './subscription/subscription.module';
import { SubscriptionOrmEntity } from '@infra/persistence/subscription.orm-entity';
import { SubscriptionEventOrmEntity } from '@infra/persistence/subscription-event.orm-entity';
import { SubscriptionSnapshotOrmEntity } from '@infra/persistence/subscription-snapshot.orm-entity';
import { IdempotencyKeyOrmEntity } from '@infra/persistence/idempotency-key.orm-entity';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { LoggerModule } from './logger.module';
import { HealthController } from './controller/health.controller';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.POSTGRES_HOST,
      port: parseInt(process.env.POSTGRES_PORT || '5433'),
      username: process.env.POSTGRES_USER,
      password: process.env.POSTGRES_PASSWORD,
      database: process.env.POSTGRES_DB,
      // RDS enforces TLS (rds.force_ssl); encrypt without CA verification (sslmode=require).
      ssl:
        process.env.POSTGRES_SSL === 'true'
          ? { rejectUnauthorized: false }
          : false,
      entities: [
        SubscriptionOrmEntity,
        SubscriptionEventOrmEntity,
        SubscriptionSnapshotOrmEntity,
        IdempotencyKeyOrmEntity,
      ],
      synchronize: false,
      logging: true,
      extra: {
        max: parseInt(process.env.DB_POOL_MAX || '20'),
        min: parseInt(process.env.DB_POOL_MIN || '5'),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
        // Bound server-side query time and stuck open transactions so an abandoned
        // request can't leave a query running forever on Postgres (a zombie query).
        // node-postgres applies these per connection; query_timeout also cancels
        // client-side.
        statement_timeout: parseInt(
          process.env.DB_STATEMENT_TIMEOUT_MS || '30000',
        ),
        idle_in_transaction_session_timeout: parseInt(
          process.env.DB_IDLE_TX_TIMEOUT_MS || '60000',
        ),
        query_timeout: parseInt(process.env.DB_QUERY_TIMEOUT_MS || '30000'),
      },
    }),
    LoggerModule,
    SubscriptionModule,
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), 'src/schema.gql'),
      sortSchema: true,
      path: '/api/subscription',
      introspection: process.env.APP_ENV === 'dev',
    }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
