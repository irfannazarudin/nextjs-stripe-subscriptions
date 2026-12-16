import Stripe from "stripe";
import { requireEnv } from "./env";

/**
 * The API version this code was written and typed against. It is the version
 * pinned by the installed `stripe` package, so request/response shapes match the
 * TypeScript types. Upgrade it deliberately, together with the SDK.
 */
export const STRIPE_API_VERSION = "2026-11-18.endive" as const;

let client: Stripe | undefined;

/** Lazily constructed, process-wide Stripe client. */
export function getStripe(): Stripe {
  client ??= new Stripe(requireEnv("STRIPE_SECRET_KEY"), {
    apiVersion: STRIPE_API_VERSION,
    appInfo: {
      name: "nextjs-stripe-subscriptions",
      url: "https://github.com/irfannazarudin/nextjs-stripe-subscriptions",
    },
  });
  return client;
}
