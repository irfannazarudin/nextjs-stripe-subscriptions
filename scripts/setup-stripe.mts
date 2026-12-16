/**
 * Creates the demo Products and Prices in your Stripe TEST account and prints
 * the env lines to paste into .env.local. Safe to run repeatedly: Products use
 * fixed ids and Prices are found by lookup key before anything is created.
 *
 *   npm run stripe:setup
 *
 * Reads STRIPE_SECRET_KEY from the environment or .env.local. Refuses live keys.
 * Runs directly on Node.js 22.18+ thanks to built-in TypeScript type stripping.
 */
import Stripe from "stripe";

interface CatalogEntry {
  envVar: string;
  lookupKey: string;
  productId: string;
  productName: string;
  unitAmount: number;
  interval?: "month" | "year";
}

const CURRENCY = "usd";

// Keep amounts in sync with `displayPrice` in lib/plans.ts.
const CATALOG: CatalogEntry[] = [
  {
    envVar: "STRIPE_PRICE_PRO_MONTHLY",
    lookupKey: "starter_pro_monthly",
    productId: "starter_pro",
    productName: "Pro",
    unitAmount: 1500,
    interval: "month",
  },
  {
    envVar: "STRIPE_PRICE_PRO_YEARLY",
    lookupKey: "starter_pro_yearly",
    productId: "starter_pro",
    productName: "Pro",
    unitAmount: 15000,
    interval: "year",
  },
  {
    envVar: "STRIPE_PRICE_CREDITS",
    lookupKey: "starter_credits_100",
    productId: "starter_credits_100",
    productName: "100 Credits",
    unitAmount: 900,
  },
];

const secretKey = process.env.STRIPE_SECRET_KEY;
if (!secretKey) {
  console.error("STRIPE_SECRET_KEY is not set. Add your test key to .env.local first.");
  process.exit(1);
}
if (!/^(sk|rk)_test_/.test(secretKey)) {
  console.error("Refusing to run with a non-test key. This script is for test mode only.");
  process.exit(1);
}

const stripe = new Stripe(secretKey, { apiVersion: "2026-11-18.endive" });

async function ensureProduct(id: string, name: string): Promise<void> {
  try {
    await stripe.products.retrieve(id);
  } catch (error) {
    if ((error as { code?: string }).code !== "resource_missing") throw error;
    await stripe.products.create({ id, name });
    console.log(`Created product ${id}`);
  }
}

async function ensurePrice(entry: CatalogEntry): Promise<string> {
  const existing = await stripe.prices.list({ lookup_keys: [entry.lookupKey], active: true, limit: 1 });
  const found = existing.data[0];
  if (found) return found.id;

  const price = await stripe.prices.create({
    product: entry.productId,
    currency: CURRENCY,
    unit_amount: entry.unitAmount,
    lookup_key: entry.lookupKey,
    ...(entry.interval ? { recurring: { interval: entry.interval } } : {}),
  });
  console.log(`Created price ${price.id} (${entry.lookupKey})`);
  return price.id;
}

const lines: string[] = [];
for (const entry of CATALOG) {
  await ensureProduct(entry.productId, entry.productName);
  lines.push(`${entry.envVar}=${await ensurePrice(entry)}`);
}

console.log("\nAdd these to .env.local:\n");
console.log(lines.join("\n"));
