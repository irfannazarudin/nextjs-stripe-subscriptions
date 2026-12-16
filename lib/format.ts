const dateFormatter = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

/** Format a Stripe unix timestamp (seconds). */
export function formatDate(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return "unknown date";
  return dateFormatter.format(new Date(unixSeconds * 1000));
}

export function formatStatus(status: string): string {
  return status.replace(/_/g, " ");
}

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** User-facing text for the `?error=` and `?notice=` codes set by the API routes. */
export const MESSAGES: Record<string, { tone: "info" | "warning" | "error"; text: string }> = {
  unknown_plan: { tone: "error", text: "That plan does not exist." },
  not_configured: {
    tone: "error",
    text: "Stripe is not configured yet. Copy .env.example to .env.local, add your test keys and price ids, then restart the dev server.",
  },
  checkout_failed: { tone: "error", text: "Could not start Checkout. Check the server logs for the Stripe error." },
  portal_failed: {
    tone: "error",
    text: "Could not open the Customer Portal. Make sure the portal is activated in your Stripe Dashboard (test mode).",
  },
  already_subscribed: {
    tone: "info",
    text: "You already have a subscription. Switch plans or cancel from the billing portal.",
  },
  no_customer: { tone: "info", text: "There is nothing to manage yet. Make a purchase first." },
};
