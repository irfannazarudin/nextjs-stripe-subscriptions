import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/auth";
import { buildCheckoutSessionParams, ensureStripeCustomer } from "@/lib/billing/checkout";
import { hasLiveSubscription } from "@/lib/billing/types";
import { getAppUrl, MissingEnvError } from "@/lib/env";
import { redirectTo } from "@/lib/http";
import { getPlan, getPriceId } from "@/lib/plans";
import { getStripe } from "@/lib/stripe";
import { getBillingStore } from "@/lib/store";

/**
 * POST /api/checkout  (form field: planId)
 *
 * Creates a Stripe Checkout Session and redirects the browser to it. Nothing is
 * granted here or on the success page; the webhook does that once Stripe confirms
 * the payment.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const plan = getPlan(String(form.get("planId") ?? ""));
  if (!plan) return redirectTo(request, "/", { error: "unknown_plan" });

  try {
    const userId = await getCurrentUserId();
    const store = getBillingStore();
    const stripe = getStripe();
    const priceId = getPriceId(plan);

    if (plan.kind === "subscription" && hasLiveSubscription(await store.getAccount(userId))) {
      // One subscription per user. Plan changes and cancellation go through the portal.
      return redirectTo(request, "/account", { notice: "already_subscribed" });
    }

    const { customerId } = await ensureStripeCustomer(stripe, store, userId);
    const session = await stripe.checkout.sessions.create(
      buildCheckoutSessionParams({
        plan,
        priceId,
        customerId,
        userId,
        appUrl: getAppUrl(request),
      }),
    );

    if (!session.url) throw new Error("Stripe did not return a Checkout URL");
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    console.error("[checkout] failed to create session", error);
    const code = error instanceof MissingEnvError ? "not_configured" : "checkout_failed";
    return redirectTo(request, "/", { error: code });
  }
}
