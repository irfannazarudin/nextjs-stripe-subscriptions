import { handleStripeWebhook } from "@/lib/billing/webhook";
import { requireEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { getBillingStore } from "@/lib/store";

/**
 * POST /api/webhooks/stripe
 *
 * Thin adapter: read the RAW body and the signature header, then delegate to
 * `handleStripeWebhook`, which verifies, deduplicates, and applies the event.
 *
 * `request.text()` returns the body exactly as sent. Never call `request.json()`
 * before verifying: re-serialized JSON no longer matches the signature.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();

  let webhookSecret: string;
  let stripe: ReturnType<typeof getStripe>;
  try {
    webhookSecret = requireEnv("STRIPE_WEBHOOK_SECRET");
    stripe = getStripe();
  } catch (error) {
    console.error("[stripe-webhook]", error);
    return Response.json({ received: false, error: "Webhook not configured" }, { status: 500 });
  }

  const result = await handleStripeWebhook({
    rawBody,
    signature: request.headers.get("stripe-signature"),
    webhookSecret,
    stripe,
    store: getBillingStore(),
  });
  return Response.json(result.body, { status: result.status });
}
