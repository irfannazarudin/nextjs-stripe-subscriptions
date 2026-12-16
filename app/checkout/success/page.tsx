import Link from "next/link";
import { connection } from "next/server";
import { AutoRefresh } from "@/components/auto-refresh";
import { StatusBadge } from "@/components/status-badge";
import { getCurrentUserId } from "@/lib/auth";
import { getBillingStore } from "@/lib/store";

/**
 * Landing page after Checkout. It deliberately grants nothing: a redirect can be
 * replayed, bookmarked, or never happen (closed tab). The webhook updates the
 * store; this page just shows the store and refreshes for a short while.
 */
export default async function CheckoutSuccessPage() {
  await connection();
  const account = await getBillingStore().getAccount(await getCurrentUserId());

  return (
    <div className="mx-auto max-w-xl text-center">
      <AutoRefresh />
      <h1 className="text-3xl font-semibold tracking-tight">Thanks for your purchase</h1>
      <p className="mt-4 text-zinc-600">
        Stripe is confirming your payment. Your account updates as soon as the webhook arrives, usually within a few
        seconds. This page refreshes automatically.
      </p>

      <div className="mt-8 rounded-2xl border border-zinc-200 bg-white p-6 text-left shadow-sm">
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-zinc-500">Subscription</dt>
            <dd className="mt-1">
              {account?.subscription ? <StatusBadge status={account.subscription.status} /> : "none yet"}
            </dd>
          </div>
          <div>
            <dt className="text-zinc-500">Credits</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{account?.credits ?? 0}</dd>
          </div>
        </dl>
      </div>

      <p className="mt-6 text-sm text-zinc-500">
        Nothing changing? Make sure <code>stripe listen</code> is running and forwarding to this app.
      </p>
      <Link
        href="/account"
        className="mt-6 inline-block rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
      >
        Go to your account
      </Link>
    </div>
  );
}
