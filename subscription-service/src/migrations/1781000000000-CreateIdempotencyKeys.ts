import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Request-idempotency store for the side-effecting subscription mutations (create, update).
 * A key is reserved IN_PROGRESS before the work runs and marked COMPLETED with the resulting
 * subscription id once it succeeds, so a retry replays instead of re-running. `expires_at`
 * bounds a stuck reservation so a crashed run's row becomes reclaimable.
 */
export class CreateIdempotencyKeys1781000000000 implements MigrationInterface {
  name = 'CreateIdempotencyKeys1781000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "idempotency_keys" (
        "idempotency_key" character varying(200) NOT NULL,
        "fingerprint" character varying(64) NOT NULL,
        "status" character varying(16) NOT NULL,
        "result" text,
        "expires_at" timestamptz NOT NULL,
        "created_at" timestamptz NOT NULL,
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_idempotency_keys" PRIMARY KEY ("idempotency_key")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" ("expires_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (process.env.ALLOW_DESTRUCTIVE_DOWN !== '1') {
      throw new Error(
        'Refusing destructive down migration (DROP would lose data). Roll forward with a new migration, or set ALLOW_DESTRUCTIVE_DOWN=1 to force (dev/teardown only).',
      );
    }
    await queryRunner.query(`DROP INDEX "idempotency_keys_expires_at_idx"`);
    await queryRunner.query(`DROP TABLE "idempotency_keys"`);
  }
}
