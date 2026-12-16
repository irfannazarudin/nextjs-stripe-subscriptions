import { readEnv, requireEnv } from "./env";

/**
 * The product catalog shown on the pricing page.
 *
 * Stripe is the source of truth for what a customer is actually charged: each plan
 * points at a Stripe Price through an environment variable. `displayPrice` is only
 * used for rendering, so keep it in sync with the Price you create in Stripe
 * (`npm run stripe:setup` creates matching Prices).
 */

interface BasePlan {
  id: string;
  name: string;
  description: string;
  displayPrice: string;
  /** Name of the env var that holds the Stripe Price id for this plan. */
  priceEnvVar: string;
  features: string[];
}

export interface CreditPackPlan extends BasePlan {
  kind: "one_time";
  /** Credits granted once the payment is confirmed by the webhook. */
  credits: number;
}

export interface SubscriptionPlan extends BasePlan {
  kind: "subscription";
  interval: "month" | "year";
}

export type Plan = CreditPackPlan | SubscriptionPlan;

export const PLANS = [
  {
    id: "pro_monthly",
    kind: "subscription",
    interval: "month",
    name: "Pro Monthly",
    description: "Everything in Pro, billed every month.",
    displayPrice: "$15 / month",
    priceEnvVar: "STRIPE_PRICE_PRO_MONTHLY",
    features: ["Unlimited projects", "Priority processing", "Cancel any time from the portal"],
  },
  {
    id: "pro_yearly",
    kind: "subscription",
    interval: "year",
    name: "Pro Yearly",
    description: "Everything in Pro, two months free.",
    displayPrice: "$150 / year",
    priceEnvVar: "STRIPE_PRICE_PRO_YEARLY",
    features: ["Unlimited projects", "Priority processing", "Switch plans from the portal"],
  },
  {
    id: "credits_100",
    kind: "one_time",
    credits: 100,
    name: "100 Credits",
    description: "A one-time credit pack. No subscription required.",
    displayPrice: "$9 one-time",
    priceEnvVar: "STRIPE_PRICE_CREDITS",
    features: ["100 usage credits", "Never expire", "Stack with any plan"],
  },
] as const satisfies readonly Plan[];

export type PlanId = (typeof PLANS)[number]["id"];

export function getPlan(id: string): Plan | undefined {
  return PLANS.find((plan) => plan.id === id);
}

/** Stripe Price id for a plan. Throws a descriptive error if it is not configured. */
export function getPriceId(plan: Plan): string {
  return requireEnv(plan.priceEnvVar);
}

/** Reverse lookup used for display, e.g. after a plan switch in the Customer Portal. */
export function findPlanByPriceId(priceId: string | null | undefined): Plan | undefined {
  if (!priceId) return undefined;
  return PLANS.find((plan) => readEnv(plan.priceEnvVar) === priceId);
}
