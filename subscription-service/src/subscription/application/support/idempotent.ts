import { ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  IdempotencyEntry,
  IdempotencyStatus,
} from '@application/ports/idempotency-store.port';
import type { IdempotencyStorePort } from '@application/ports/idempotency-store.port';

/** A reservation older than this is treated as abandoned (crashed run) and may be reclaimed. */
const TTL_MS = 2 * 60 * 1000;

/**
 * Runs `operation` at most once per Idempotency-Key: a retry replays the recorded result. The
 * reservation is atomic, so a concurrent duplicate is rejected (409) or replayed once the first
 * request completes. Without a key, the operation runs unguarded.
 */
export async function runIdempotent<T>(
  store: IdempotencyStorePort,
  key: string | undefined,
  fingerprint: string,
  operation: () => Promise<T>,
  encode: (result: T) => string,
  decode: (stored: string) => Promise<T>,
): Promise<T> {
  if (!key) return operation();

  const existing = await store.find(key);
  if (existing) return replay(existing, fingerprint, decode);

  if (!(await store.reserve(key, fingerprint, TTL_MS))) {
    const entry = await store.find(key);
    if (entry) return replay(entry, fingerprint, decode);
    throw new ConflictException(
      'A request with this Idempotency-Key is already in progress',
    );
  }

  try {
    const result = await operation();
    await store.complete(key, encode(result));
    return result;
  } catch (error) {
    await store.release(key);
    throw error;
  }
}

async function replay<T>(
  entry: IdempotencyEntry,
  fingerprint: string,
  decode: (stored: string) => Promise<T>,
): Promise<T> {
  if (entry.fingerprint !== fingerprint) {
    throw new ConflictException(
      'Idempotency-Key was reused with a different request',
    );
  }
  if (entry.status !== IdempotencyStatus.COMPLETED || entry.result == null) {
    throw new ConflictException(
      'A request with this Idempotency-Key is already in progress',
    );
  }
  return decode(entry.result);
}

/** Stable hash of the request, so a replay of a reused key with a changed body is rejected. */
export function fingerprint(...parts: Array<string | undefined>): string {
  return createHash('sha256')
    .update(parts.map((p) => p ?? '').join('\n'))
    .digest('hex');
}
