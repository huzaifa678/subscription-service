/**
 * Driven port: request idempotency for the side-effecting subscription mutations
 * (create, update). The key (the forwarded `Idempotency-Key`) is reserved before the
 * work starts and completed with an encoded result afterwards, so a retry replays the
 * recorded result instead of re-running.
 *
 * `reserve` is atomic (a single conflict-handling insert), so concurrent retries can't
 * both win; `complete` records the result once the work has committed.
 */
export enum IdempotencyStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
}

export interface IdempotencyEntry {
  key: string;
  fingerprint: string;
  status: IdempotencyStatus;
  result: string | null;
}

export interface IdempotencyStorePort {
  /** The stored entry for `key`, or null if none exists or an IN_PROGRESS one has expired. */
  find(key: string): Promise<IdempotencyEntry | null>;

  /**
   * Insert an IN_PROGRESS reservation for `key` iff none exists (or the existing one has
   * expired and can be reclaimed). Resolves true if this caller won the reservation.
   */
  reserve(key: string, fingerprint: string, ttlMs: number): Promise<boolean>;

  /** Mark the reservation COMPLETED and store the encoded result a retry should replay. */
  complete(key: string, result: string): Promise<void>;

  /** Drop the reservation (on failure) so the operation can be retried. */
  release(key: string): Promise<void>;
}

/** DI token for {@link IdempotencyStorePort}. */
export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');
