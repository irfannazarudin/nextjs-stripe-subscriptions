import type { BillingAccount } from "../billing/types";
import type { BillingStore, BillingStoreTx } from "./types";

/** The whole dataset, small enough to load and save in one piece. */
export interface StoreData {
  accounts: Record<string, BillingAccount>;
  /** Stripe event id -> ISO timestamp it was processed. */
  processedEvents: Record<string, string>;
}

export function emptyStoreData(): StoreData {
  return { accounts: {}, processedEvents: {} };
}

/** Transaction view over an in-memory draft of the dataset. */
class DraftTx implements BillingStoreTx {
  /** Set by any write, so read-only transactions skip the save. */
  dirty = false;

  constructor(private readonly draft: StoreData) {}

  async getAccount(userId: string) {
    const account = this.draft.accounts[userId];
    return account ? structuredClone(account) : null;
  }

  async findAccountByCustomerId(customerId: string) {
    const account = Object.values(this.draft.accounts).find((a) => a.stripeCustomerId === customerId);
    return account ? structuredClone(account) : null;
  }

  async saveAccount(account: BillingAccount) {
    this.draft.accounts[account.userId] = structuredClone(account);
    this.dirty = true;
  }

  async hasProcessedEvent(eventId: string) {
    return Object.hasOwn(this.draft.processedEvents, eventId);
  }

  async markEventProcessed(eventId: string) {
    this.draft.processedEvents[eventId] = new Date().toISOString();
    this.dirty = true;
  }
}

/**
 * Base class for the demo stores: every operation loads a snapshot, works on a
 * draft copy, and saves it only if the operation succeeds. Operations are
 * serialized with a promise queue, which makes `transaction` atomic within a
 * single Node.js process (not across multiple server instances).
 */
export abstract class SnapshotBillingStore implements BillingStore {
  private queue: Promise<unknown> = Promise.resolve();

  protected abstract load(): Promise<StoreData>;
  protected abstract save(data: StoreData): Promise<void>;

  transaction<T>(fn: (tx: BillingStoreTx) => Promise<T>): Promise<T> {
    const run = async () => {
      const draft = structuredClone(await this.load());
      const tx = new DraftTx(draft);
      const result = await fn(tx);
      if (tx.dirty) await this.save(draft);
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  getAccount(userId: string) {
    return this.transaction((tx) => tx.getAccount(userId));
  }

  findAccountByCustomerId(customerId: string) {
    return this.transaction((tx) => tx.findAccountByCustomerId(customerId));
  }

  saveAccount(account: BillingAccount) {
    return this.transaction((tx) => tx.saveAccount(account));
  }

  hasProcessedEvent(eventId: string) {
    return this.transaction((tx) => tx.hasProcessedEvent(eventId));
  }

  markEventProcessed(eventId: string) {
    return this.transaction((tx) => tx.markEventProcessed(eventId));
  }
}
