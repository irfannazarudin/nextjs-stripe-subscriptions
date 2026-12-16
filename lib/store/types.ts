import type { BillingAccount } from "../billing/types";

/** Reads and writes available inside a transaction. */
export interface BillingStoreTx {
  getAccount(userId: string): Promise<BillingAccount | null>;
  findAccountByCustomerId(customerId: string): Promise<BillingAccount | null>;
  saveAccount(account: BillingAccount): Promise<void>;
  hasProcessedEvent(eventId: string): Promise<boolean>;
  markEventProcessed(eventId: string): Promise<void>;
}

/**
 * The only persistence contract the app depends on.
 *
 * Two implementations ship with the starter (memory and JSON file) so it runs with
 * zero infrastructure. To use a real database, implement this interface and return
 * your implementation from `getBillingStore()` in `lib/store/index.ts`.
 *
 * `transaction` must run `fn` atomically: either every write inside it is
 * committed or none is, and concurrent transactions touching the same rows must
 * not interleave. Webhook processing relies on this so that "check event id,
 * apply change, record event id" happens exactly once even when Stripe delivers
 * the same event twice at the same moment.
 *
 * With a SQL database that typically means:
 * - `BEGIN`, `SELECT ... FOR UPDATE` on the account row, writes, `COMMIT`
 * - `accounts.stripe_customer_id` unique and indexed
 * - `processed_stripe_events.event_id` as a primary key, so a racing duplicate
 *   fails on insert and its transaction rolls back
 */
export interface BillingStore extends BillingStoreTx {
  transaction<T>(fn: (tx: BillingStoreTx) => Promise<T>): Promise<T>;
}
