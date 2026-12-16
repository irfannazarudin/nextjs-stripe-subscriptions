import type Stripe from "stripe";
import type { BillingStore, BillingStoreTx } from "../store/types";
import {
  applyCheckoutSession,
  applyInvoicePaid,
  applyInvoicePaymentFailed,
  applySubscription,
  applySubscriptionDeleted,
  idOf,
  type ReduceResult,
} from "./reducers";
import { createEmptyAccount, type BillingAccount } from "./types";

/** Event types this app reacts to. Subscribe your webhook endpoint to exactly these. */
export const HANDLED_EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

export type HandledEventType = (typeof HANDLED_EVENT_TYPES)[number];

export type ProcessResult =
  | { outcome: "applied"; eventId: string; type: string; userId: string }
  | { outcome: "ignored"; eventId: string; type: string; reason: string }
  | { outcome: "duplicate"; eventId: string; type: string };

export function isHandledEventType(type: string): type is HandledEventType {
  return (HANDLED_EVENT_TYPES as readonly string[]).includes(type);
}

/**
 * Apply a verified Stripe event to the store exactly once.
 *
 * Runs in a single store transaction:
 * - An already-processed event id returns "duplicate" without touching state.
 *   Stripe delivers at least once and retries on any non-2xx or timeout, so
 *   duplicates are normal, not exceptional.
 * - The state change and the processed event id are committed together. If
 *   anything throws, neither is saved, the route responds 500, and Stripe's
 *   retry applies the event later.
 */
export async function processStripeEvent(event: Stripe.Event, store: BillingStore): Promise<ProcessResult> {
  return store.transaction(async (tx) => {
    if (await tx.hasProcessedEvent(event.id)) {
      return { outcome: "duplicate", eventId: event.id, type: event.type };
    }
    const result = await applyEvent(event, tx);
    await tx.markEventProcessed(event.id);
    return result;
  });
}

async function applyEvent(event: Stripe.Event, store: BillingStoreTx): Promise<ProcessResult> {
  const base = { eventId: event.id, type: event.type };
  const ignored = (reason: string): ProcessResult => ({ outcome: "ignored", ...base, reason });

  let target: AccountTarget;
  let reduce: (account: BillingAccount) => ReduceResult;

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      target = {
        userId: session.client_reference_id ?? session.metadata?.userId ?? null,
        customerId: idOf(session.customer),
      };
      reduce = (account) => applyCheckoutSession(account, session, event.created);
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const subscription = event.data.object;
      target = { userId: subscription.metadata?.userId ?? null, customerId: idOf(subscription.customer) };
      reduce = (account) => applySubscription(account, subscription, event.created);
      break;
    }
    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      target = { userId: subscription.metadata?.userId ?? null, customerId: idOf(subscription.customer) };
      reduce = (account) => applySubscriptionDeleted(account, subscription, event.created);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = event.data.object;
      target = {
        userId: invoice.parent?.subscription_details?.metadata?.userId ?? null,
        customerId: idOf(invoice.customer),
      };
      reduce =
        event.type === "invoice.paid"
          ? (account) => applyInvoicePaid(account, invoice, event.created)
          : (account) => applyInvoicePaymentFailed(account, invoice, event.created);
      break;
    }
    default:
      return ignored("event type is not handled");
  }

  const account = await resolveAccount(store, target);
  if (!account) return ignored("no user matches this customer");

  const result = reduce(account);
  if (!result.changed) return ignored(result.reason);

  await store.saveAccount(result.account);
  return { outcome: "applied", ...base, userId: result.account.userId };
}

interface AccountTarget {
  /** Our user id, from client_reference_id or metadata we attached at checkout. */
  userId: string | null;
  customerId: string | null;
}

/**
 * Find the account an event belongs to. The Stripe customer id is the primary key
 * (it is saved before checkout starts, so it is known even if events arrive out of
 * order). The user id we put in metadata is the fallback.
 */
async function resolveAccount(store: BillingStoreTx, target: AccountTarget): Promise<BillingAccount | null> {
  if (target.customerId) {
    const byCustomer = await store.findAccountByCustomerId(target.customerId);
    if (byCustomer) return byCustomer;
  }
  if (target.userId) {
    return (await store.getAccount(target.userId)) ?? createEmptyAccount(target.userId);
  }
  return null;
}
