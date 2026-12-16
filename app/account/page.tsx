import Link from "next/link";
import { Notice } from "@/components/notice";
import { StatusBadge } from "@/components/status-badge";
import { getCurrentUserId } from "@/lib/auth";
import { hasActiveSubscription, type BillingAccount } from "@/lib/billing/types";
import { firstParam, formatDate, MESSAGES } from "@/lib/format";
import { findPlanByPriceId } from "@/lib/plans";
import { getBillingStore } from "@/lib/store";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AccountPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const message = MESSAGES[firstParam(params.error) ?? firstParam(params.notice) ?? ""];

  const userId = await getCurrentUserId();
  const account = await getBillingStore().getAccount(userId);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
        <p className="mt-2 text-zinc-600">
          Everything on this page comes from the local store, which only webhooks update.
        </p>
      </div>

      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {account?.paymentFailed ? (
        <Notice tone="warning" title="Your last payment failed">
          Update your payment method in the billing portal.
          {account.nextPaymentAttempt ? ` Stripe will retry on ${formatDate(account.nextPaymentAttempt)}.` : null}
        </Notice>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <SubscriptionCard account={account} />
        <CreditsCard credits={account?.credits ?? 0} />
      </div>

      <details className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm">
        <summary className="cursor-pointer font-medium">Developer details</summary>
        <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 font-mono text-xs text-zinc-700">
          <dt className="text-zinc-500">User id</dt>
          <dd>{userId}</dd>
          <dt className="text-zinc-500">Stripe customer</dt>
          <dd>{account?.stripeCustomerId ?? "none yet"}</dd>
          <dt className="text-zinc-500">Subscription</dt>
          <dd>{account?.subscription?.id ?? "none"}</dd>
          <dt className="text-zinc-500">Price</dt>
          <dd>{account?.subscription?.priceId ?? "none"}</dd>
          <dt className="text-zinc-500">Last updated</dt>
          <dd>{account?.updatedAt ?? "never"}</dd>
        </dl>
      </details>
    </div>
  );
}

function SubscriptionCard({ account }: { account: BillingAccount | null }) {
  const subscription = account?.subscription ?? null;
  const planName = findPlanByPriceId(subscription?.priceId)?.name ?? "Pro";

  return (
    <section className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Subscription</h2>
      {subscription ? (
        <>
          <div className="mt-4 flex items-center gap-3">
            <p className="text-2xl font-semibold">{planName}</p>
            <StatusBadge status={subscription.status} />
          </div>
          <p className="mt-2 text-sm text-zinc-600">{describeRenewal(account)}</p>
        </>
      ) : (
        <>
          <p className="mt-4 text-2xl font-semibold">Free</p>
          <p className="mt-2 text-sm text-zinc-600">You do not have a subscription.</p>
        </>
      )}
      <div className="mt-6 flex-1" />
      <div className="flex flex-wrap gap-3">
        {account?.stripeCustomerId ? (
          <form action="/api/portal" method="post">
            <button
              type="submit"
              className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700"
            >
              Manage billing
            </button>
          </form>
        ) : null}
        {!hasActiveSubscription(account) ? (
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
          >
            See plans
          </Link>
        ) : null}
      </div>
    </section>
  );
}

function describeRenewal(account: BillingAccount | null): string {
  const subscription = account?.subscription;
  if (!subscription) return "";
  if (subscription.status === "canceled") return "This subscription has ended.";
  if (subscription.cancelAt) return `Cancels on ${formatDate(subscription.cancelAt)}.`;
  if (subscription.cancelAtPeriodEnd) return `Cancels on ${formatDate(subscription.currentPeriodEnd)}.`;
  if (subscription.currentPeriodEnd) return `Renews on ${formatDate(subscription.currentPeriodEnd)}.`;
  return "Waiting for Stripe to confirm the billing period.";
}

function CreditsCard({ credits }: { credits: number }) {
  return (
    <section className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Credits</h2>
      <p className="mt-4 text-4xl font-semibold tabular-nums">{credits.toLocaleString("en-US")}</p>
      <p className="mt-2 text-sm text-zinc-600">One-time credits never expire.</p>
      <div className="mt-6 flex-1" />
      <div>
        <Link
          href="/#one-time-heading"
          className="inline-block rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
        >
          Buy more credits
        </Link>
      </div>
    </section>
  );
}
