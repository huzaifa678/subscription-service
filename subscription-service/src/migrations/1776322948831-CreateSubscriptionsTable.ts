import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSubscriptionsTable1776322948831 implements MigrationInterface {
  name = 'CreateSubscriptionsTable1776322948831';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The `subscriptions` table itself must be created here — this migration only
    // ever shipped the index DDL, so `migration:run` failed with
    // `relation "subscriptions" does not exist`. gen_random_uuid() is a PG13+ core
    // function (no uuid-ossp extension / privilege needed on RDS PG16).
    await queryRunner.query(
      `CREATE TYPE "public"."subscriptions_status_enum" AS ENUM('ACTIVE', 'TRIALING', 'PAST_DUE', 'CANCELED', 'EXPIRED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "subscriptions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "planId" text NOT NULL,
        "status" "public"."subscriptions_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "currentPeriodStart" TIMESTAMP WITH TIME ZONE NOT NULL,
        "currentPeriodEnd" TIMESTAMP WITH TIME ZONE NOT NULL,
        "cancelAtPeriodEnd" boolean NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_subscriptions" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2a37d226c4f58242548e53c6b" ON "subscriptions" ("userId", "status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a52decd5a2fd2bd8215c503606" ON "subscriptions" ("currentPeriodEnd") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6ccf973355b70645eff37774de" ON "subscriptions" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fbdba4e2ac694cf8c9cecf4dc8" ON "subscriptions" ("userId") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fbdba4e2ac694cf8c9cecf4dc8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6ccf973355b70645eff37774de"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a52decd5a2fd2bd8215c503606"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f2a37d226c4f58242548e53c6b"`,
    );
    await queryRunner.query(`DROP TABLE "subscriptions"`);
    await queryRunner.query(`DROP TYPE "public"."subscriptions_status_enum"`);
  }
}
