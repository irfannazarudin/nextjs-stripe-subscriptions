import type Stripe from "stripe";
import { createEmptyAccount, type BillingAccount } from "@/lib/billing/types";

/**
 * Minimal Stripe object builders. They contain only the fields this app reads,
 * cast to the full Stripe types, which keeps tests short and focused.
 */

export const USER_ID = "user_123";
export const CUSTOMER_ID = "cus_123";
export const SUBSCRIPTION_ID = "sub_123";
export const PRICE_ID = "price_monthly";

/** 2026-01-01T00:00:00Z */
export const T0 = 1_767_225_600;
export const DAY = 86_400;

let eventCounter = 0;

type EventOf<T extends Stripe.Event["type"]> = Extract<Stripe.Event, { type: T }>;

export function makeEvent<T extends Stripe.Event["type"]>(
  type: T,
  object: EventOf<T>["data"]["object"],
  options: { id?: string; created?: number } = {},
): EventOf<T> {
  eventCounter += 1;
  return {
    id: options.id ?? `evt_${eventCounter}`,
    object: "event",
    type,
    created: options.created ?? T0,
    livemode: false,
    api_version: "2026-11-18.endive",
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    data: { object },
  } as unknown as EventOf<T>;
}

export function makeAccount(overrides: Partial<BillingAccount> = {}): BillingAccount {
  return { ...createEmptyAccount(USER_ID, new Date(0)), stripeCustomerId: CUSTOMER_ID, ...overrides };
}

export function makeCheckoutSession(overrides: Partial<Stripe.Checkout.Session> = {}): Stripe.Checkout.Session {
  return {
    id: "cs_test_123",
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    status: "complete",
    customer: CUSTOMER_ID,
    client_reference_id: USER_ID,
    subscription: null,
    metadata: { userId: USER_ID, planId: "credits_100", priceId: "price_credits", credits: "100" },
    ...overrides,
  } as Stripe.Checkout.Session;
}

export function makeSubscription(
  overrides: Partial<Stripe.Subscription> = {},
  item: { priceId?: string; interval?: string; periodEnd?: number } = {},
): Stripe.Subscription {
  return {
    id: SUBSCRIPTION_ID,
    object: "subscription",
    customer: CUSTOMER_ID,
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    metadata: { userId: USER_ID, planId: "pro_monthly" },
    items: {
      object: "list",
      data: [
        {
          id: "si_123",
          current_period_start: T0,
          current_period_end: item.periodEnd ?? T0 + 30 * DAY,
          price: { id: item.priceId ?? PRICE_ID, recurring: { interval: item.interval ?? "month" } },
        },
      ],
    },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

export function makeInvoice(
  overrides: Partial<Stripe.Invoice> = {},
  options: { subscriptionId?: string | null; periodEnd?: number } = {},
): Stripe.Invoice {
  const subscriptionId = options.subscriptionId === undefined ? SUBSCRIPTION_ID : options.subscriptionId;
  return {
    id: "in_123",
    object: "invoice",
    customer: CUSTOMER_ID,
    status: "paid",
    next_payment_attempt: null,
    parent: subscriptionId
      ? {
          type: "subscription_details",
          quote_details: null,
          subscription_details: { subscription: subscriptionId, metadata: { userId: USER_ID } },
        }
      : null,
    lines: {
      object: "list",
      data: [{ id: "il_123", period: { start: T0, end: options.periodEnd ?? T0 + 30 * DAY } }],
    },
    ...overrides,
  } as unknown as Stripe.Invoice;
}
