import path from "node:path";
import { readEnv } from "../env";
import { FileBillingStore } from "./file-store";
import { MemoryBillingStore } from "./memory-store";
import type { BillingStore } from "./types";

export type { BillingStore } from "./types";

// Cached on globalThis so the instance survives module reloads in `next dev`.
const globalForStore = globalThis as typeof globalThis & { __billingStore?: BillingStore };

/**
 * Returns the configured store. Swap this for a database-backed implementation
 * (Postgres, Firestore, ...) in production; see README "Taking it to production".
 */
export function getBillingStore(): BillingStore {
  globalForStore.__billingStore ??= createStore();
  return globalForStore.__billingStore;
}

function createStore(): BillingStore {
  const kind = readEnv("BILLING_STORE") ?? "file";
  switch (kind) {
    case "memory":
      return new MemoryBillingStore();
    case "file":
      return new FileBillingStore(
        // The ignore hint stops Next.js from tracing the whole project into the server bundle.
        path.resolve(/*turbopackIgnore: true*/ process.cwd(), readEnv("BILLING_STORE_PATH") ?? ".data/billing-store.json"),
      );
    default:
      throw new Error(`Unknown BILLING_STORE "${kind}". Use "file" or "memory".`);
  }
}
