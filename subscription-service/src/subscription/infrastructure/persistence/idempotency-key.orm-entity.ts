import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Request-idempotency record for a side-effecting subscription mutation (create / update).
 * One row per `Idempotency-Key`: reserved IN_PROGRESS before the work runs, then COMPLETED
 * with the resulting subscription id. `expiresAt` bounds a stuck reservation so a crashed run
 * does not block retries forever.
 */
@Entity('idempotency_keys')
export class IdempotencyKeyOrmEntity {
  @PrimaryColumn({ name: 'idempotency_key', type: 'varchar', length: 200 })
  key!: string;

  @Column({ name: 'fingerprint', type: 'varchar', length: 64 })
  fingerprint!: string;

  @Column({ name: 'status', type: 'varchar', length: 16 })
  status!: string;

  @Column({ name: 'result', type: 'text', nullable: true })
  result!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
