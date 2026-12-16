import type Stripe from "stripe";
import type { BillingStore } from "../store/types";
import { processStripeEvent, type ProcessResult } from "./process-event";

export type VerifyResult = { ok: true; event: Stripe.Event } | { ok: false; error: string };

/**
 * Verify the `Stripe-Signature` header against the RAW request body.
 *
 * The body must be the exact bytes Stripe sent. Parsing it as JSON and
 * re-serializing changes whitespace and key order, and the signature check fails.
 */
export function verifyStripeEvent(
  stripe: Pick<Stripe, "webhooks">,
  rawBody: string,
  signature: string | null,
  webhookSecret: string,
): VerifyResult {
  if (!signature) return { ok: false, error: "Missing Stripe-Signature header" };
  try {
    return { ok: true, event: stripe.webhooks.constructEvent(rawBody, signature, webhookSecret) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid signature" };
  }
}

export interface WebhookRequest {
  rawBody: string;
  signature: string | null;
  webhookSecret: string;
  stripe: Pick<Stripe, "webhooks">;
  store: BillingStore;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

export interface WebhookResponse {
  status: number;
  body: { received: boolean; outcome?: ProcessResult["outcome"]; error?: string };
}

/**
 * Framework-agnostic webhook handler. The Next.js route only reads the raw body
 * and header and passes them here, which keeps this fully unit-testable.
 *
 * Status codes matter to Stripe:
 * - 400 for a bad signature (do not retry: it will never verify)
 * - 500 when processing fails (Stripe retries with backoff for up to 3 days)
 * - 200 for everything else, including duplicates and ignored events
 */
export async function handleStripeWebhook(request: WebhookRequest): Promise<WebhookResponse> {
  const { logger = console } = request;

  const verified = verifyStripeEvent(request.stripe, request.rawBody, request.signature, request.webhookSecret);
  if (!verified.ok) {
    logger.warn(`[stripe-webhook] signature verification failed: ${verified.error}`);
    return { status: 400, body: { received: false, error: "Invalid signature" } };
  }

  const { event } = verified;
  try {
    const result = await processStripeEvent(event, request.store);
    logger.info(`[stripe-webhook] ${event.type} ${event.id}: ${describe(result)}`);
    return { status: 200, body: { received: true, outcome: result.outcome } };
  } catch (error) {
    logger.error(`[stripe-webhook] failed to process ${event.type} ${event.id}`, error);
    return { status: 500, body: { received: false, error: "Webhook processing failed" } };
  }
}

function describe(result: ProcessResult): string {
  switch (result.outcome) {
    case "applied":
      return `applied to user ${result.userId}`;
    case "ignored":
      return `ignored (${result.reason})`;
    case "duplicate":
      return "duplicate, already processed";
  }
}
