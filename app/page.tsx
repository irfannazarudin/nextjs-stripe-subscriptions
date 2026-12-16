import { Notice } from "@/components/notice";
import { PlanCard } from "@/components/plan-card";
import { getCurrentUserId } from "@/lib/auth";
import { hasLiveSubscription } from "@/lib/billing/types";
import { getMissingStripeEnv } from "@/lib/env";
import { firstParam, MESSAGES } from "@/lib/format";
import { findPlanByPriceId, PLANS, type Plan } from "@/lib/plans";
import { getBillingStore } from "@/lib/store";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function PricingPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const message = MESSAGES[firstParam(params.error) ?? ""];
  const missingEnv = getMissingStripeEnv();

  const account = await getBillingStore().getAccount(await getCurrentUserId());
  const hasSubscription = hasLiveSubscription(account);
  const currentPlanId = hasSubscription ? findPlanByPriceId(account?.subscription?.priceId)?.id : undefined;

  const actionFor = (plan: Plan) => {
    if (plan.kind === "one_time" || !hasSubscription) return "checkout" as const;
    return plan.id === currentPlanId ? ("current" as const) : ("portal" as const);
  };

  const subscriptions = PLANS.filter((plan) => plan.kind === "subscription");
  const oneTime = PLANS.filter((plan) => plan.kind === "one_time");

  return (
    <div className="space-y-12">
      <section className="max-w-2xl">
        <h1 className="text-4xl font-semibold tracking-tight">Simple pricing</h1>
        <p className="mt-4 text-lg text-zinc-600">
          Subscribe for ongoing access or buy a one-time credit pack. Payments run through Stripe Checkout, and your
          account updates when Stripe&apos;s webhook confirms the payment.
        </p>
      </section>

      {missingEnv.length > 0 ? (
        <Notice tone="warning" title="Stripe is not configured">
          Set {missingEnv.join(", ")} in <code>.env.local</code> (see <code>.env.example</code>) and restart the dev
          server. The pages render without keys; buttons will not work until they are set.
        </Notice>
      ) : null}

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <section aria-labelledby="subscriptions-heading">
        <h2 id="subscriptions-heading" className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Subscriptions
        </h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          {subscriptions.map((plan) => (
            <PlanCard key={plan.id} plan={plan} action={actionFor(plan)} highlighted={plan.id === "pro_yearly"} />
          ))}
        </div>
      </section>

      <section aria-labelledby="one-time-heading">
        <h2 id="one-time-heading" className="text-sm font-semibold uppercase tracking-wide text-zinc-500">
          One-time purchase
        </h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          {oneTime.map((plan) => (
            <PlanCard key={plan.id} plan={plan} action={actionFor(plan)} />
          ))}
        </div>
      </section>
    </div>
  );
}
