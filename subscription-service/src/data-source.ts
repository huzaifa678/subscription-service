import 'reflect-metadata';
import 'dotenv/config';
import { DataSource } from 'typeorm';
import { SubscriptionOrmEntity } from '@infra/persistence/subscription.orm-entity';
import { SubscriptionEventOrmEntity } from '@infra/persistence/subscription-event.orm-entity';
import { SubscriptionSnapshotOrmEntity } from '@infra/persistence/subscription-snapshot.orm-entity';
import { IdempotencyKeyOrmEntity } from '@infra/persistence/idempotency-key.orm-entity';

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST,
  port: parseInt(process.env.POSTGRES_PORT || '5433'),
  username: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
  // RDS enforces TLS (rds.force_ssl). sslmode=require.
  ssl:
    process.env.POSTGRES_SSL === 'true' ? { rejectUnauthorized: false } : false,
  entities: [
    SubscriptionOrmEntity,
    SubscriptionEventOrmEntity,
    SubscriptionSnapshotOrmEntity,
    IdempotencyKeyOrmEntity,
  ],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
});
