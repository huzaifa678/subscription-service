import { Resolver, Query, Mutation, Args, ID, Context } from '@nestjs/graphql';
import { SubscriptionType } from '@interface/graphql/subscription.type';
import { CreateSubscriptionInput } from '@application/dtos/create-subscription.dto';
import { UpdateSubscriptionInput } from '@application/dtos/update-subscription.dto';
import { GetSubscription } from '@application/use-cases/get-subscription.use-case';
import { CreateSubscription } from '@application/use-cases/create-subscription.use-case';
import { UpdateSubscription } from '@application/use-cases/update-subscription.use-case';
import { withSpan } from '@lib/tracing';
import { WinstonLogger } from '@logger/winston.logger';

/**
 * Wraps a resolver action with a span plus uniform start/success/failure logs.
 *
 * Kept as a module-level function rather than a class method on purpose: the
 * resolver's GraphQL type is named `Subscription` (the reserved root operation
 * type), so any extra method on the @Resolver class gets bound as a
 * `Subscription.<name>` field resolver with no matching schema field, which
 * makes @graphql-tools' makeExecutableSchema throw at boot
 * ("Subscription.trace defined in resolvers, but not in schema").
 */
async function traced<T>(
  logger: WinstonLogger,
  label: string,
  spanName: string,
  action: () => Promise<T>,
): Promise<T> {
  logger.log(`subscription-resolver: ${label} starting`);
  try {
    const result = await withSpan(spanName, action);
    logger.log(`subscription-resolver: ${label} succeeded`);
    return result;
  } catch (error) {
    logger.error(`subscription-resolver: ${label} failed`, error);
    throw error;
  }
}

@Resolver(() => SubscriptionType)
export class SubscriptionResolver {
  constructor(
    private readonly getSubscriptionUseCase: GetSubscription,
    private readonly createSubscriptionUseCase: CreateSubscription,
    private readonly updateSubscriptionUseCase: UpdateSubscription,
    private readonly logger: WinstonLogger,
  ) {}

  @Query(() => SubscriptionType)
  subscription(@Args('id', { type: () => ID }) id: string) {
    return traced(this.logger, `findById id=${id}`, 'subscription.query', () =>
      this.getSubscriptionUseCase.execute(id),
    );
  }

  @Mutation(() => SubscriptionType)
  createSubscription(
    @Args('input') input: CreateSubscriptionInput,
    @Context()
    ctx?: { req?: { headers?: Record<string, string | string[] | undefined> } },
  ) {
    const raw = ctx?.req?.headers?.['idempotency-key'];
    const idempotencyKey = Array.isArray(raw) ? raw[0] : raw;
    return traced(
      this.logger,
      'createSubscription',
      'subscription.create',
      () => this.createSubscriptionUseCase.execute(input, idempotencyKey),
    );
  }

  @Mutation(() => SubscriptionType)
  updateSubscription(
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: UpdateSubscriptionInput,
    @Context()
    ctx?: { req?: { headers?: Record<string, string | string[] | undefined> } },
  ) {
    const raw = ctx?.req?.headers?.['idempotency-key'];
    const idempotencyKey = Array.isArray(raw) ? raw[0] : raw;
    return traced(
      this.logger,
      `updateSubscription id=${id}`,
      'subscription.update',
      () => this.updateSubscriptionUseCase.execute(id, input, idempotencyKey),
    );
  }
}
