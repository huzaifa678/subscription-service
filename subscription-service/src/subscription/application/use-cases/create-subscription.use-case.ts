import {
  ConflictException,
  Inject,
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { v5 as uuidv5 } from 'uuid';
import { CreateSubscriptionInput } from '@application/dtos/create-subscription.dto';
import { Subscription } from '@domain/subscription';
import { SubscriptionCreationError } from '@domain/subscription.errors';
import { SUBSCRIPTION_REPOSITORY } from '@application/ports/subscription-repository.port';
import type { SubscriptionRepositoryPort } from '@application/ports/subscription-repository.port';
import { EventStoreConcurrencyError } from '@application/ports/event-store.port';
import { IDEMPOTENCY_STORE } from '@application/ports/idempotency-store.port';
import type { IdempotencyStorePort } from '@application/ports/idempotency-store.port';
import { fingerprint, runIdempotent } from '@application/support/idempotent';
import { CircuitBreakerService } from '@infra/resilience/circuit-breaker.service';
import type { Breaker } from '@application/support/breaker';

/** Fixed namespace for deriving a deterministic subscription id from an Idempotency-Key. */
const IDEMPOTENCY_NAMESPACE = '8f1b6a52-3f2a-4e9c-9b7d-2a6c1e0f4d3b';

/**
 * Use-case: open a new subscription (guarded by a circuit breaker).
 *
 * The `subscription.created` event is raised by the aggregate and appended to the
 * event store by the repository; it reaches Kafka out of band via the
 * transactional-outbox relay, so this use-case no longer publishes directly (no
 * persist-then-publish dual write).
 */
@Injectable()
export class CreateSubscription implements OnApplicationShutdown {
  private readonly breaker: Breaker<[Subscription], Subscription>;

  constructor(
    @Inject(SUBSCRIPTION_REPOSITORY)
    private readonly repository: SubscriptionRepositoryPort,
    @Inject(IDEMPOTENCY_STORE)
    private readonly idempotencyStore: IdempotencyStorePort,
    breakerService: CircuitBreakerService,
  ) {
    this.breaker = breakerService.create(
      (subscription: Subscription) => this.repository.save(subscription),
      undefined,
      () => {
        throw new ServiceUnavailableException(
          'Subscription service unavailable while creating subscription',
        );
      },
    );
  }

  async execute(
    input: CreateSubscriptionInput,
    idempotencyKey?: string,
  ): Promise<Subscription> {
    // A deterministic id (from the key) is the crash-reclaim safety net: a re-run collides on the
    // event store. The store gives the replay / in-flight / fingerprint semantics on top.
    const id = idempotencyKey
      ? uuidv5(`subscription:${idempotencyKey}`, IDEMPOTENCY_NAMESPACE)
      : undefined;

    return runIdempotent(
      this.idempotencyStore,
      idempotencyKey,
      fingerprint(input.userId, input.planId, input.billingCustomerId),
      () => this.createOnce(input, id),
      (subscription) => subscription.id,
      (resultId) => this.loadOrThrow(resultId),
    );
  }

  private async createOnce(
    input: CreateSubscriptionInput,
    id?: string,
  ): Promise<Subscription> {
    try {
      const result = await this.breaker.fire(Subscription.create(input, id));
      if (!result) throw new SubscriptionCreationError();
      return result;
    } catch (error) {
      // A crash-reclaim re-run produced the same deterministic id, which collided on the event
      // store's uniqueness; return the subscription the original request created.
      if (id && error instanceof EventStoreConcurrencyError) {
        const existing = await this.repository.findById(id);
        if (existing) return existing;
      }
      throw error;
    }
  }

  private async loadOrThrow(id: string): Promise<Subscription> {
    const existing = await this.repository.findById(id);
    if (!existing) {
      throw new ConflictException(
        'The idempotent result is no longer available; retry with a new key',
      );
    }
    return existing;
  }

  onApplicationShutdown() {
    this.breaker.shutdown();
  }
}
