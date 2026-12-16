import { describe, expect, it, vi } from "vitest";
import { buildCheckoutSessionParams, ensureStripeCustomer } from "@/lib/billing/checkout";
import { getPlan, type Plan } from "@/lib/plans";
import { MemoryBillingStore } from "@/lib/store/memory-store";
import { makeAccount } from "./helpers/fixtures";

const plan = (id: string): Plan => {
  const found = getPlan(id);
  if (!found) throw new Error(`missing plan ${id}`);
  return found;
};

const input = { priceId: "price_abc", customerId: "cus_123", userId: "user_123", appUrl: "https://example.test" };

describe("buildCheckoutSessionParams", () => {
  it("builds a one-time payment session that carries the credit amount", () => {
    const params = buildCheckoutSessionParams({ ...input, plan: plan("credits_100") });
    expect(params).toMatchObject({
      mode: "payment",
      customer: "cus_123",
      client_reference_id: "user_123",
      line_items: [{ price: "price_abc", quantity: 1 }],
      metadata: { userId: "user_123", planId: "credits_100", priceId: "price_abc", credits: "100" },
      payment_intent_data: { metadata: { credits: "100" } },
      success_url: "https://example.test/checkout/success?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: "https://example.test/checkout/cancel",
    });
    expect(params).not.toHaveProperty("subscription_data");
  });

  it("builds a subscription session that tags the subscription with the user id", () => {
    const params = buildCheckoutSessionParams({ ...input, plan: plan("pro_yearly") });
    expect(params).toMatchObject({
      mode: "subscription",
      subscription_data: { metadata: { userId: "user_123", planId: "pro_yearly" } },
    });
    expect(params.metadata).not.toHaveProperty("credits");
    expect(params).not.toHaveProperty("payment_intent_data");
  });
});

describe("ensureStripeCustomer", () => {
  const fakeStripe = () => ({ customers: { create: vi.fn().mockResolvedValue({ id: "cus_new" }) } });

  it("creates a customer once, with an idempotency key, and saves it", async () => {
    const store = new MemoryBillingStore();
    const stripe = fakeStripe();

    const first = await ensureStripeCustomer(stripe as never, store, "user_9");
    const second = await ensureStripeCustomer(stripe as never, store, "user_9");

    expect(first.customerId).toBe("cus_new");
    expect(second.customerId).toBe("cus_new");
    expect(stripe.customers.create).toHaveBeenCalledTimes(1);
    expect(stripe.customers.create).toHaveBeenCalledWith(
      { metadata: { userId: "user_9" } },
      { idempotencyKey: "create-customer-user_9" },
    );
    expect((await store.getAccount("user_9"))?.stripeCustomerId).toBe("cus_new");
  });

  it("reuses an existing customer id without calling Stripe", async () => {
    const store = new MemoryBillingStore();
    await store.saveAccount(makeAccount({ stripeCustomerId: "cus_existing", credits: 5 }));
    const stripe = fakeStripe();

    const result = await ensureStripeCustomer(stripe as never, store, "user_123");
    expect(result.customerId).toBe("cus_existing");
    expect(result.account.credits).toBe(5);
    expect(stripe.customers.create).not.toHaveBeenCalled();
  });
});
