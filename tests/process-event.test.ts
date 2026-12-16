import { beforeEach, describe, expect, it } from "vitest";
import { processStripeEvent } from "@/lib/billing/process-event";
import { MemoryBillingStore } from "@/lib/store/memory-store";
import {
  CUSTOMER_ID,
  DAY,
  makeAccount,
  makeCheckoutSession,
  makeEvent,
  makeInvoice,
  makeSubscription,
  SUBSCRIPTION_ID,
  T0,
  USER_ID,
} from "./helpers/fixtures";

let store: MemoryBillingStore;

beforeEach(async () => {
  store = new MemoryBillingStore();
  // Mirrors production: /api/checkout saves the Stripe customer id before redirecting.
  await store.saveAccount(makeAccount());
});

describe("processStripeEvent", () => {
  it("checkout.session.completed (payment) grants credits", async () => {
    const result = await processStripeEvent(makeEvent("checkout.session.completed", makeCheckoutSession()), store);
    expect(result).toMatchObject({ outcome: "applied", userId: USER_ID });
    expect((await store.getAccount(USER_ID))?.credits).toBe(100);
  });

  it("checkout.session.async_payment_succeeded grants credits for a delayed payment", async () => {
    const unpaid = makeCheckoutSession({ payment_status: "unpaid" });
    await processStripeEvent(makeEvent("checkout.session.completed", unpaid), store);
    expect((await store.getAccount(USER_ID))?.credits).toBe(0);

    const paid = makeCheckoutSession({ payment_status: "paid" });
    await processStripeEvent(makeEvent("checkout.session.async_payment_succeeded", paid), store);
    expect((await store.getAccount(USER_ID))?.credits).toBe(100);
  });

  it("checkout.session.completed (subscription) starts tracking the subscription", async () => {
    const session = makeCheckoutSession({ mode: "subscription", subscription: SUBSCRIPTION_ID });
    await processStripeEvent(makeEvent("checkout.session.completed", session), store);
    expect((await store.getAccount(USER_ID))?.subscription?.id).toBe(SUBSCRIPTION_ID);
  });

  it("customer.subscription.updated syncs the subscription", async () => {
    const subscription = makeSubscription({ status: "active", cancel_at_period_end: true });
    await processStripeEvent(makeEvent("customer.subscription.updated", subscription), store);
    expect((await store.getAccount(USER_ID))?.subscription).toMatchObject({
      id: SUBSCRIPTION_ID,
      status: "active",
      cancelAtPeriodEnd: true,
    });
  });

  it("customer.subscription.deleted ends the subscription", async () => {
    await processStripeEvent(makeEvent("customer.subscription.created", makeSubscription(), { created: T0 }), store);
    await processStripeEvent(
      makeEvent("customer.subscription.deleted", makeSubscription({ status: "canceled" }), { created: T0 + 10 }),
      store,
    );
    expect((await store.getAccount(USER_ID))?.subscription?.status).toBe("canceled");
  });

  it("invoice.paid extends the paid-through date", async () => {
    await processStripeEvent(makeEvent("customer.subscription.created", makeSubscription()), store);
    await processStripeEvent(makeEvent("invoice.paid", makeInvoice({}, { periodEnd: T0 + 60 * DAY })), store);
    expect((await store.getAccount(USER_ID))?.subscription?.currentPeriodEnd).toBe(T0 + 60 * DAY);
  });

  it("invoice.payment_failed flags the account", async () => {
    await processStripeEvent(makeEvent("customer.subscription.created", makeSubscription()), store);
    await processStripeEvent(makeEvent("invoice.payment_failed", makeInvoice({ status: "open" })), store);
    expect((await store.getAccount(USER_ID))?.paymentFailed).toBe(true);
  });

  it("applies the newest state when events arrive out of order", async () => {
    const newer = makeEvent("customer.subscription.updated", makeSubscription({ status: "canceled" }), {
      created: T0 + 100,
    });
    const older = makeEvent("customer.subscription.updated", makeSubscription({ status: "active" }), {
      created: T0 + 50,
    });
    await processStripeEvent(newer, store);
    const result = await processStripeEvent(older, store);
    expect(result.outcome).toBe("ignored");
    expect((await store.getAccount(USER_ID))?.subscription?.status).toBe("canceled");
  });

  it("falls back to metadata.userId when the customer is not linked yet", async () => {
    const fresh = new MemoryBillingStore();
    const event = makeEvent("customer.subscription.created", makeSubscription({ customer: "cus_unlinked" }));
    await processStripeEvent(event, fresh);
    const account = await fresh.getAccount(USER_ID);
    expect(account?.stripeCustomerId).toBe("cus_unlinked");
    expect(account?.subscription?.id).toBe(SUBSCRIPTION_ID);
  });

  it("ignores events for customers it does not know", async () => {
    const subscription = makeSubscription({ customer: "cus_unknown", metadata: {} });
    const result = await processStripeEvent(makeEvent("customer.subscription.updated", subscription), store);
    expect(result).toMatchObject({ outcome: "ignored", reason: "no user matches this customer" });
  });

  it("ignores unhandled event types but still records them", async () => {
    const event = makeEvent("customer.created", { id: CUSTOMER_ID } as never);
    expect((await processStripeEvent(event, store)).outcome).toBe("ignored");
    expect(await store.hasProcessedEvent(event.id)).toBe(true);
  });

  describe("idempotency", () => {
    it("applies a redelivered event only once", async () => {
      const event = makeEvent("checkout.session.completed", makeCheckoutSession());
      expect((await processStripeEvent(event, store)).outcome).toBe("applied");
      expect((await processStripeEvent(event, store)).outcome).toBe("duplicate");
      expect((await store.getAccount(USER_ID))?.credits).toBe(100);
    });

    it("applies concurrent duplicate deliveries only once", async () => {
      const event = makeEvent("checkout.session.completed", makeCheckoutSession());
      const results = await Promise.all([processStripeEvent(event, store), processStripeEvent(event, store)]);
      expect(results.map((r) => r.outcome).sort()).toEqual(["applied", "duplicate"]);
      expect((await store.getAccount(USER_ID))?.credits).toBe(100);
    });

    it("does not lose updates when different events are processed concurrently", async () => {
      const events = [1, 2, 3].map(() => makeEvent("checkout.session.completed", makeCheckoutSession()));
      await Promise.all(events.map((event) => processStripeEvent(event, store)));
      expect((await store.getAccount(USER_ID))?.credits).toBe(300);
    });

    it("treats distinct events for the same purchase independently (dedupe is by event id)", async () => {
      await processStripeEvent(makeEvent("checkout.session.completed", makeCheckoutSession(), { id: "evt_a" }), store);
      await processStripeEvent(makeEvent("checkout.session.completed", makeCheckoutSession(), { id: "evt_b" }), store);
      expect((await store.getAccount(USER_ID))?.credits).toBe(200);
    });
  });
});
