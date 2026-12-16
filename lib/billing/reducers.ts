import type Stripe from "stripe";
import { ENDED_STATUSES, type BillingAccount, type SubscriptionState } from "./types";

/**
 * Pure state transitions: (account, Stripe object, event time) -> next account.
 *
 * No I/O, no clock, no environment. Each function returns a new account object or
 * the same object when nothing should change. This is the code worth unit testing,
 * and it stays the same whichever database you plug in.
 */

export type ReduceResult =
  | { changed: true; account: BillingAccount }
  | { changed: false; account: BillingAccount; reason: string };

function changed(account: BillingAccount, eventCreated: number): ReduceResult {
  return { changed: true, account: { ...account, updatedAt: new Date(eventCreated * 1000).toISOString() } };
}

function unchanged(account: BillingAccount, reason: string): ReduceResult {
  return { changed: false, account, reason };
}

/** Stripe fields are often `string | ExpandedObject | null`. Return the id either way. */
export function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/** Parse the credit amount this app wrote into Checkout Session metadata. */
export function parseCredits(metadata: Stripe.Metadata | null | undefined): number | null {
  const raw = metadata?.credits;
  if (!raw || !/^\d+$/.test(raw)) return null;
  const credits = Number(raw);
  return Number.isSafeInteger(credits) && credits > 0 ? credits : null;
}

/**
 * Whether an event about `incomingId` may overwrite the tracked subscription.
 * A user has at most one tracked subscription. A different subscription only
 * replaces it once the tracked one has ended, so a late event about an old,
 * canceled subscription never clobbers a newer active one.
 */
function canTrack(current: SubscriptionState | null, incomingId: string): boolean {
  if (!current || current.id === incomingId) return true;
  return ENDED_STATUSES.has(current.status);
}

/** Events can arrive out of order. Ignore anything older than what we already applied. */
function isStale(current: SubscriptionState | null, incomingId: string, eventCreated: number): boolean {
  return current?.id === incomingId && eventCreated < current.lastEventCreated;
}

/** checkout.session.completed and checkout.session.async_payment_succeeded */
export function applyCheckoutSession(
  account: BillingAccount,
  session: Stripe.Checkout.Session,
  eventCreated: number,
): ReduceResult {
  const customerId = idOf(session.customer);
  const withCustomer: BillingAccount =
    customerId && !account.stripeCustomerId ? { ...account, stripeCustomerId: customerId } : account;

  if (session.mode === "payment") {
    // Delayed payment methods (bank debits, vouchers) complete the session with
    // payment_status "unpaid". Credits are granted on async_payment_succeeded instead.
    if (session.payment_status !== "paid") {
      return unchanged(withCustomer, `payment_status is "${session.payment_status}"`);
    }
    const credits = parseCredits(session.metadata);
    if (credits === null) return unchanged(withCustomer, "session has no valid credits metadata");
    return changed({ ...withCustomer, credits: withCustomer.credits + credits }, eventCreated);
  }

  if (session.mode === "subscription") {
    const subscriptionId = idOf(session.subscription);
    if (!subscriptionId) return unchanged(withCustomer, "session has no subscription");

    const current = withCustomer.subscription;
    // customer.subscription.* events carry the authoritative state; if one already
    // arrived for this subscription, keep it and only link the customer.
    if (current?.id === subscriptionId) {
      return withCustomer === account ? unchanged(account, "subscription already tracked") : changed(withCustomer, eventCreated);
    }
    if (!canTrack(current, subscriptionId)) {
      return unchanged(withCustomer, "a different subscription is still live");
    }
    return changed(
      {
        ...withCustomer,
        subscription: {
          id: subscriptionId,
          status: session.payment_status === "paid" ? "active" : "incomplete",
          priceId: session.metadata?.priceId ?? null,
          interval: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          cancelAt: null,
          // 0 so the first customer.subscription.* event always wins over this placeholder.
          lastEventCreated: 0,
        },
      },
      eventCreated,
    );
  }

  return unchanged(withCustomer, `unsupported checkout mode "${session.mode}"`);
}

/** Latest period end across all subscription items (periods live on items in current API versions). */
export function subscriptionPeriodEnd(subscription: Stripe.Subscription): number | null {
  const ends = subscription.items.data.map((item) => item.current_period_end);
  return ends.length > 0 ? Math.max(...ends) : null;
}

/** customer.subscription.created / customer.subscription.updated / customer.subscription.deleted */
export function applySubscription(
  account: BillingAccount,
  subscription: Stripe.Subscription,
  eventCreated: number,
): ReduceResult {
  const current = account.subscription;
  if (isStale(current, subscription.id, eventCreated)) {
    return unchanged(account, "event is older than the last applied subscription event");
  }
  if (!canTrack(current, subscription.id)) {
    return unchanged(account, "a different subscription is still live");
  }

  const price = subscription.items.data[0]?.price;
  return changed(
    {
      ...account,
      stripeCustomerId: account.stripeCustomerId ?? idOf(subscription.customer),
      subscription: {
        id: subscription.id,
        status: subscription.status,
        priceId: price?.id ?? null,
        interval: price?.recurring?.interval ?? null,
        currentPeriodEnd: subscriptionPeriodEnd(subscription),
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        cancelAt: subscription.cancel_at,
        lastEventCreated: eventCreated,
      },
    },
    eventCreated,
  );
}

/** customer.subscription.deleted: the subscription has ended; access stops now. */
export function applySubscriptionDeleted(
  account: BillingAccount,
  subscription: Stripe.Subscription,
  eventCreated: number,
): ReduceResult {
  const result = applySubscription(account, { ...subscription, status: "canceled" }, eventCreated);
  if (!result.changed) return result;
  return { changed: true, account: { ...result.account, paymentFailed: false, nextPaymentAttempt: null } };
}

/** The subscription an invoice belongs to, or null for one-off invoices. */
export function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  return idOf(invoice.parent?.subscription_details?.subscription ?? null);
}

/**
 * invoice.paid: the recurring "keep provisioning" signal. Extends the paid-through
 * date and clears any payment failure flag. Status changes themselves arrive via
 * customer.subscription.updated.
 */
export function applyInvoicePaid(account: BillingAccount, invoice: Stripe.Invoice, eventCreated: number): ReduceResult {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return unchanged(account, "invoice is not for a subscription");
  const current = account.subscription;
  if (current?.id !== subscriptionId) return unchanged(account, "invoice is for an untracked subscription");

  const lineEnds = invoice.lines.data.map((line) => line.period.end);
  const paidThrough = Math.max(current.currentPeriodEnd ?? 0, ...lineEnds);
  return changed(
    {
      ...account,
      paymentFailed: false,
      nextPaymentAttempt: null,
      subscription: { ...current, currentPeriodEnd: paidThrough > 0 ? paidThrough : null },
    },
    eventCreated,
  );
}

/**
 * invoice.payment_failed: flag the account so the UI can ask the user to update
 * their payment method. Stripe retries automatically (Smart Retries) and the
 * subscription status moves to past_due via customer.subscription.updated.
 */
export function applyInvoicePaymentFailed(
  account: BillingAccount,
  invoice: Stripe.Invoice,
  eventCreated: number,
): ReduceResult {
  const subscriptionId = invoiceSubscriptionId(invoice);
  if (!subscriptionId) return unchanged(account, "invoice is not for a subscription");
  if (account.subscription?.id !== subscriptionId) return unchanged(account, "invoice is for an untracked subscription");

  return changed({ ...account, paymentFailed: true, nextPaymentAttempt: invoice.next_payment_attempt }, eventCreated);
}
