import type Stripe from "stripe";

/** Subscription state as last reported by Stripe webhooks. */
export interface SubscriptionState {
  id: string;
  status: Stripe.Subscription.Status;
  priceId: string | null;
  interval: string | null;
  /** Unix seconds. End of the period that has been paid for. */
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  /** Unix seconds. Set when the subscription is scheduled to cancel. */
  cancelAt: number | null;
  /**
   * `created` timestamp of the newest Stripe event applied to this subscription.
   * Stripe does not guarantee delivery order, so older events are ignored.
   */
  lastEventCreated: number;
}

/** Everything this app knows about a user's billing. */
export interface BillingAccount {
  userId: string;
  stripeCustomerId: string | null;
  credits: number;
  subscription: SubscriptionState | null;
  /** True after invoice.payment_failed until the next invoice.paid. */
  paymentFailed: boolean;
  /** Unix seconds. When Stripe will retry a failed payment, if known. */
  nextPaymentAttempt: number | null;
  /** ISO timestamp of the last change. */
  updatedAt: string;
}

/**
 * Statuses that grant access to paid features. Some products also treat
 * `past_due` as a grace period; add it here if that matches your policy.
 */
export const ACCESS_STATUSES: ReadonlySet<string> = new Set(["active", "trialing"]);

/** Statuses after which a subscription will never become active again. */
export const ENDED_STATUSES: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

export function createEmptyAccount(userId: string, now: Date = new Date()): BillingAccount {
  return {
    userId,
    stripeCustomerId: null,
    credits: 0,
    subscription: null,
    paymentFailed: false,
    nextPaymentAttempt: null,
    updatedAt: now.toISOString(),
  };
}

export function hasActiveSubscription(account: BillingAccount | null): boolean {
  return Boolean(account?.subscription && ACCESS_STATUSES.has(account.subscription.status));
}

/** True while a subscription exists that has not ended (including past_due and unpaid). */
export function hasLiveSubscription(account: BillingAccount | null): boolean {
  return Boolean(account?.subscription && !ENDED_STATUSES.has(account.subscription.status));
}
