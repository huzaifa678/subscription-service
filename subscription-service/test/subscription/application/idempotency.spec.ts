import { CreateSubscription } from '@application/use-cases/create-subscription.use-case';
import { UpdateSubscription } from '@application/use-cases/update-subscription.use-case';
import { Subscription } from '@domain/subscription';
import {
  IdempotencyEntry,
  IdempotencyStatus,
  IdempotencyStorePort,
} from '@application/ports/idempotency-store.port';
import { TypeOrmIdempotencyStore } from '@infra/persistence/typeorm-idempotency-store.adapter';

/** In-memory store so the use-cases can be exercised without a database. */
class FakeIdempotencyStore implements IdempotencyStorePort {
  private readonly entries = new Map<string, IdempotencyEntry>();

  async find(key: string): Promise<IdempotencyEntry | null> {
    return this.entries.get(key) ?? null;
  }
  async reserve(key: string, fingerprint: string): Promise<boolean> {
    if (this.entries.has(key)) return false;
    this.entries.set(key, {
      key,
      fingerprint,
      status: IdempotencyStatus.IN_PROGRESS,
      result: null,
    });
    return true;
  }
  async complete(key: string, result: string): Promise<void> {
    const entry = this.entries.get(key)!;
    this.entries.set(key, {
      ...entry,
      status: IdempotencyStatus.COMPLETED,
      result,
    });
  }
  async release(key: string): Promise<void> {
    this.entries.delete(key);
  }
}

// A breaker that just runs the operation (the real circuit breaker is tested elsewhere).
const passthroughBreakerService = {
  create: (fn: (arg: any) => Promise<any>) => ({
    fire: (arg: any) => fn(arg),
    shutdown: () => {},
  }),
};

describe('subscription idempotency', () => {
  it('createSubscription replays on retry with the same key', async () => {
    const saved: Subscription[] = [];
    const repository = {
      save: jest.fn(async (s: Subscription) => {
        saved.push(s);
        return s;
      }),
      findById: jest.fn(
        async (id: string) => saved.find((s) => s.id === id) ?? null,
      ),
    };

    const useCase = new CreateSubscription(
      repository as any,
      new FakeIdempotencyStore(),
      passthroughBreakerService as any,
    );

    const input = { userId: 'u1', planId: 'p1' } as any;
    const first = await useCase.execute(input, 'key-create');
    const replay = await useCase.execute(input, 'key-create');

    expect(first.id).toBe(replay.id);
    expect(repository.save).toHaveBeenCalledTimes(1); // the subscription was opened once
  });

  it('updateSubscription replays on retry with the same key', async () => {
    const existing = Subscription.create({
      userId: 'u1',
      planId: 'p1',
    }).markPersisted();
    const repository = {
      findById: jest.fn(async () => existing),
      save: jest.fn(async (s: Subscription) => s),
    };

    const useCase = new UpdateSubscription(
      repository as any,
      new FakeIdempotencyStore(),
    );

    const input = { cancelAtPeriodEnd: true } as any;
    const first = await useCase.execute(existing.id, input, 'key-update');
    const replay = await useCase.execute(existing.id, input, 'key-update');

    expect(first.id).toBe(replay.id);
    expect(repository.save).toHaveBeenCalledTimes(1); // the update was applied once
  });

  it('TypeOrm adapter reserves atomically and maps rows', async () => {
    const repo = {
      findOne: jest.fn().mockResolvedValue(null),
      query: jest.fn().mockResolvedValue([{ idempotency_key: 'k' }]),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    const store = new TypeOrmIdempotencyStore(repo as any);

    expect(await store.find('k')).toBeNull();
    expect(await store.reserve('k', 'fp', 1000)).toBe(true); // RETURNING yielded a row
    await store.complete('k', 'result');
    await store.release('k');

    expect(repo.query).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenCalledTimes(1);
    expect(repo.delete).toHaveBeenCalledTimes(1);
  });
});
