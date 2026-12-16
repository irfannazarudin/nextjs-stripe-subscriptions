import type Stripe from "stripe";
import type { Plan } from "../plans";
import type { BillingStore } from "../store/types";
import { createEmptyAccount, type BillingAccount } from "./types";

export interface CheckoutParamsInput {
  plan: Plan;
  priceId: string;
  customerId: string;
  userId: string;
  appUrl: string;
}

/**
 * Build the Checkout Session request. Pure, so the exact parameters sent to
 * Stripe are covered by unit tests.
 *
 * The user id is attached three ways so every webhook can be traced back to a
 * user: `client_reference_id`, session metadata, and metadata on the resulting
 * Subscription or PaymentIntent.
 */
export function buildCheckoutSessionParams(input: CheckoutParamsInput): Stripe.Checkout.SessionCreateParams {
  const { plan, priceId, customerId, userId, appUrl } = input;
  const metadata: Record<string, string> = { userId, planId: plan.id, priceId };
  if (plan.kind === "one_time") metadata.credits = String(plan.credits);

  const common = {
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    metadata,
    allow_promotion_codes: true,
    // {CHECKOUT_SESSION_ID} is replaced by Stripe. The success page must NOT
    // fulfill anything based on this redirect; the webhook is the source of truth.
    success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/checkout/cancel`,
  } satisfies Stripe.Checkout.SessionCreateParams;

  if (plan.kind === "one_time") {
    return { ...common, mode: "payment", payment_intent_data: { metadata } };
  }
  return { ...common, mode: "subscription", subscription_data: { metadata: { userId, planId: plan.id } } };
}

/**
 * Return the user's Stripe Customer id, creating the Customer on first use.
 *
 * Creating the Customer before Checkout (instead of letting Checkout create one)
 * means the customer id is saved before any webhook fires, so events can always
 * be matched to a user even when they arrive out of order. The idempotency key
 * makes a racing second request get the same Customer back from Stripe.
 */
export async function ensureStripeCustomer(
  stripe: Pick<Stripe, "customers">,
  store: BillingStore,
  userId: string,
): Promise<{ account: BillingAccount; customerId: string }> {
  const existing = await store.getAccount(userId);
  if (existing?.stripeCustomerId) return { account: existing, customerId: existing.stripeCustomerId };

  // Network call outside the transaction; never hold a store lock while waiting on Stripe.
  const customer = await stripe.customers.create(
    { metadata: { userId } },
    { idempotencyKey: `create-customer-${userId}` },
  );

  return store.transaction(async (tx) => {
    const account = (await tx.getAccount(userId)) ?? createEmptyAccount(userId);
    if (account.stripeCustomerId) return { account, customerId: account.stripeCustomerId };
    const updated: BillingAccount = { ...account, stripeCustomerId: customer.id, updatedAt: new Date().toISOString() };
    await tx.saveAccount(updated);
    return { account: updated, customerId: customer.id };
  });
}
