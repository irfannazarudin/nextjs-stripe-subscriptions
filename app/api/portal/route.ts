import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/auth";
import { getAppUrl, MissingEnvError } from "@/lib/env";
import { redirectTo } from "@/lib/http";
import { getStripe } from "@/lib/stripe";
import { getBillingStore } from "@/lib/store";

/**
 * POST /api/portal
 *
 * Opens the Stripe Customer Portal, where the user can update their payment
 * method, switch plans, view invoices, or cancel. Changes made there reach this
 * app through customer.subscription.* webhooks.
 */
export async function POST(request: Request) {
  try {
    const userId = await getCurrentUserId();
    const account = await getBillingStore().getAccount(userId);
    if (!account?.stripeCustomerId) {
      return redirectTo(request, "/account", { notice: "no_customer" });
    }

    const portal = await getStripe().billingPortal.sessions.create({
      customer: account.stripeCustomerId,
      return_url: `${getAppUrl(request)}/account`,
    });
    return NextResponse.redirect(portal.url, 303);
  } catch (error) {
    console.error("[portal] failed to create session", error);
    const code = error instanceof MissingEnvError ? "not_configured" : "portal_failed";
    return redirectTo(request, "/account", { error: code });
  }
}
