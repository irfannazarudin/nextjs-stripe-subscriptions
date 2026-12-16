import { describe, expect, it } from "vitest";
import {
  applyCheckoutSession,
  applyInvoicePaid,
  applyInvoicePaymentFailed,
  applySubscription,
  applySubscriptionDeleted,
  parseCredits,
} from "@/lib/billing/reducers";
import type { SubscriptionState } from "@/lib/billing/types";
import {
  CUSTOMER_ID,
  DAY,
  makeAccount,
  makeCheckoutSession,
  makeInvoice,
  makeSubscription,
  PRICE_ID,
  SUBSCRIPTION_ID,
  T0,
} from "./helpers/fixtures";

const trackedSubscription = (overrides: Partial<SubscriptionState> = {}): SubscriptionState => ({
  id: SUBSCRIPTION_ID,
  status: "active",
  priceId: PRICE_ID,
  interval: "month",
  currentPeriodEnd: T0 + 30 * DAY,
  cancelAtPeriodEnd: false,
  cancelAt: null,
  lastEventCreated: T0,
  ...overrides,
});

describe("parseCredits", () => {
  it.each([
    [{ credits: "100" }, 100],
    [{ credits: "0" }, null],
    [{ credits: "-5" }, null],
    [{ credits: "1.5" }, null],
    [{ credits: "abc" }, null],
    [{}, null],
    [null, null],
  ])("parses %j as %j", (metadata, expected) => {
    expect(parseCredits(metadata)).toBe(expected);
  });
});

describe("applyCheckoutSession: one-time payment", () => {
  it("grants credits from metadata when the session is paid", () => {
    const result = applyCheckoutSession(makeAccount({ credits: 5 }), makeCheckoutSession(), T0);
    expect(result.changed).toBe(true);
    expect(result.account.credits).toBe(105);
  });

  it("does not grant credits while an async payment is still pending", () => {
    const result = applyCheckoutSession(makeAccount(), makeCheckoutSession({ payment_status: "unpaid" }), T0);
    expect(result.changed).toBe(false);
    expect(result.account.credits).toBe(0);
  });

  it("ignores sessions without valid credits metadata", () => {
    const session = makeCheckoutSession({ metadata: { userId: "user_123" } });
    expect(applyCheckoutSession(makeAccount(), session, T0).changed).toBe(false);
  });

  it("links the Stripe customer if the account did not have one", () => {
    const result = applyCheckoutSession(makeAccount({ stripeCustomerId: null }), makeCheckoutSession(), T0);
    expect(result.account.stripeCustomerId).toBe(CUSTOMER_ID);
  });

  it("does not mutate its input", () => {
    const account = makeAccount();
    applyCheckoutSession(account, makeCheckoutSession(), T0);
    expect(account.credits).toBe(0);
  });
});

describe("applyCheckoutSession: subscription", () => {
  const subscriptionSession = () =>
    makeCheckoutSession({
      mode: "subscription",
      subscription: SUBSCRIPTION_ID,
      metadata: { userId: "user_123", planId: "pro_monthly", priceId: PRICE_ID },
    });

  it("starts tracking the new subscription", () => {
    const result = applyCheckoutSession(makeAccount(), subscriptionSession(), T0);
    expect(result.changed).toBe(true);
    expect(result.account.subscription).toMatchObject({ id: SUBSCRIPTION_ID, status: "active", priceId: PRICE_ID });
    // Placeholder must lose to any real customer.subscription.* event.
    expect(result.account.subscription?.lastEventCreated).toBe(0);
  });

  it("keeps authoritative data if a subscription event already arrived", () => {
    const existing = trackedSubscription({ status: "trialing", lastEventCreated: T0 + 10 });
    const result = applyCheckoutSession(makeAccount({ subscription: existing }), subscriptionSession(), T0 + 20);
    expect(result.changed).toBe(false);
    expect(result.account.subscription).toEqual(existing);
  });

  it("does not replace a different subscription that is still live", () => {
    const other = trackedSubscription({ id: "sub_other" });
    const result = applyCheckoutSession(makeAccount({ subscription: other }), subscriptionSession(), T0);
    expect(result.changed).toBe(false);
    expect(result.account.subscription?.id).toBe("sub_other");
  });
});

describe("applySubscription (customer.subscription.created / updated)", () => {
  it("syncs status, price, interval, period end and cancellation", () => {
    const subscription = makeSubscription(
      { status: "past_due", cancel_at_period_end: true, cancel_at: T0 + 30 * DAY },
      { priceId: "price_yearly", interval: "year", periodEnd: T0 + 365 * DAY },
    );
    const result = applySubscription(makeAccount(), subscription, T0 + 5);
    expect(result.account.subscription).toEqual({
      id: SUBSCRIPTION_ID,
      status: "past_due",
      priceId: "price_yearly",
      interval: "year",
      currentPeriodEnd: T0 + 365 * DAY,
      cancelAtPeriodEnd: true,
      cancelAt: T0 + 30 * DAY,
      lastEventCreated: T0 + 5,
    });
  });

  it("ignores events older than the last applied one (out-of-order delivery)", () => {
    const account = makeAccount({ subscription: trackedSubscription({ status: "canceled", lastEventCreated: T0 + 100 }) });
    const result = applySubscription(account, makeSubscription({ status: "active" }), T0 + 50);
    expect(result.changed).toBe(false);
    expect(result.account.subscription?.status).toBe("canceled");
  });

  it("replaces a subscription that has ended with a new one", () => {
    const account = makeAccount({ subscription: trackedSubscription({ id: "sub_old", status: "canceled" }) });
    const result = applySubscription(account, makeSubscription(), T0);
    expect(result.account.subscription?.id).toBe(SUBSCRIPTION_ID);
  });

  it("ignores events about another subscription while the tracked one is live", () => {
    const account = makeAccount({ subscription: trackedSubscription({ id: "sub_current" }) });
    const result = applySubscription(account, makeSubscription({ id: "sub_old", status: "canceled" }), T0 + 10);
    expect(result.changed).toBe(false);
  });
});

describe("applySubscriptionDeleted (customer.subscription.deleted)", () => {
  it("marks the subscription canceled and clears payment failure flags", () => {
    const account = makeAccount({
      subscription: trackedSubscription(),
      paymentFailed: true,
      nextPaymentAttempt: T0 + DAY,
    });
    const result = applySubscriptionDeleted(account, makeSubscription({ status: "canceled" }), T0 + 10);
    expect(result.account.subscription?.status).toBe("canceled");
    expect(result.account.paymentFailed).toBe(false);
    expect(result.account.nextPaymentAttempt).toBeNull();
  });

  it("is ignored when stale", () => {
    const account = makeAccount({ subscription: trackedSubscription({ lastEventCreated: T0 + 100 }) });
    expect(applySubscriptionDeleted(account, makeSubscription(), T0).changed).toBe(false);
  });
});

describe("applyInvoicePaid (invoice.paid)", () => {
  it("extends the paid-through date and clears payment failure", () => {
    const account = makeAccount({ subscription: trackedSubscription(), paymentFailed: true, nextPaymentAttempt: T0 });
    const result = applyInvoicePaid(account, makeInvoice({}, { periodEnd: T0 + 60 * DAY }), T0 + 30 * DAY);
    expect(result.account.subscription?.currentPeriodEnd).toBe(T0 + 60 * DAY);
    expect(result.account.paymentFailed).toBe(false);
    expect(result.account.nextPaymentAttempt).toBeNull();
  });

  it("never moves the paid-through date backwards", () => {
    const account = makeAccount({ subscription: trackedSubscription({ currentPeriodEnd: T0 + 90 * DAY }) });
    const result = applyInvoicePaid(account, makeInvoice({}, { periodEnd: T0 + 30 * DAY }), T0);
    expect(result.account.subscription?.currentPeriodEnd).toBe(T0 + 90 * DAY);
  });

  it("ignores invoices that are not for a subscription", () => {
    const account = makeAccount({ subscription: trackedSubscription() });
    expect(applyInvoicePaid(account, makeInvoice({}, { subscriptionId: null }), T0).changed).toBe(false);
  });

  it("ignores invoices for a subscription it is not tracking", () => {
    const account = makeAccount({ subscription: trackedSubscription() });
    expect(applyInvoicePaid(account, makeInvoice({}, { subscriptionId: "sub_other" }), T0).changed).toBe(false);
  });
});

describe("applyInvoicePaymentFailed (invoice.payment_failed)", () => {
  it("flags the account and records the next retry", () => {
    const account = makeAccount({ subscription: trackedSubscription() });
    const result = applyInvoicePaymentFailed(account, makeInvoice({ next_payment_attempt: T0 + 3 * DAY }), T0);
    expect(result.account.paymentFailed).toBe(true);
    expect(result.account.nextPaymentAttempt).toBe(T0 + 3 * DAY);
    // Status changes arrive separately via customer.subscription.updated.
    expect(result.account.subscription?.status).toBe("active");
  });

  it("ignores invoices for a subscription it is not tracking", () => {
    expect(applyInvoicePaymentFailed(makeAccount(), makeInvoice(), T0).changed).toBe(false);
  });
});
