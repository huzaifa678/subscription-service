import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IdempotencyKeyOrmEntity } from '@infra/persistence/idempotency-key.orm-entity';
import {
  IdempotencyEntry,
  IdempotencyStatus,
  IdempotencyStorePort,
} from '@application/ports/idempotency-store.port';

/**
 * TypeORM-backed {@link IdempotencyStorePort} over the `idempotency_keys` table.
 *
 * `reserve` is a single `INSERT … ON CONFLICT` so concurrent callers can't both win and a
 * conflict never raises; the other methods are single statements. The reservation is best-effort
 * coordination — correctness on a crash-reclaim comes from the deterministic create id and the
 * naturally-idempotent update, not from this record.
 */
@Injectable()
export class TypeOrmIdempotencyStore implements IdempotencyStorePort {
  constructor(
    @InjectRepository(IdempotencyKeyOrmEntity)
    private readonly repository: Repository<IdempotencyKeyOrmEntity>,
  ) {}

  async find(key: string): Promise<IdempotencyEntry | null> {
    const row = await this.repository.findOne({ where: { key } });
    if (!row) return null;
    if (
      row.status === IdempotencyStatus.IN_PROGRESS &&
      row.expiresAt.getTime() < Date.now()
    ) {
      return null; // expired reservation: treat as absent
    }
    return {
      key: row.key,
      fingerprint: row.fingerprint,
      status: row.status as IdempotencyStatus,
      result: row.result,
    };
  }

  async reserve(
    key: string,
    fingerprint: string,
    ttlMs: number,
  ): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlMs);
    const rows = await this.repository.query(
      `INSERT INTO idempotency_keys
         (idempotency_key, fingerprint, status, result, expires_at, created_at, updated_at)
       VALUES ($1, $2, 'IN_PROGRESS', NULL, $3, $4, $4)
       ON CONFLICT (idempotency_key) DO UPDATE
         SET fingerprint = EXCLUDED.fingerprint,
             status      = 'IN_PROGRESS',
             result      = NULL,
             expires_at  = EXCLUDED.expires_at,
             updated_at  = EXCLUDED.updated_at
       WHERE idempotency_keys.status = 'IN_PROGRESS'
         AND idempotency_keys.expires_at < $4
       RETURNING idempotency_key`,
      [key, fingerprint, expiresAt, now],
    );
    return rows.length > 0;
  }

  async complete(key: string, result: string): Promise<void> {
    await this.repository.update(
      { key },
      { status: IdempotencyStatus.COMPLETED, result, updatedAt: new Date() },
    );
  }

  async release(key: string): Promise<void> {
    await this.repository.delete({ key });
  }
}
