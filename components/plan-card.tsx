import type { Plan } from "@/lib/plans";

type Action = "checkout" | "current" | "portal";

export function PlanCard({ plan, action, highlighted = false }: { plan: Plan; action: Action; highlighted?: boolean }) {
  return (
    <div
      className={`flex flex-col rounded-2xl border bg-white p-6 shadow-sm ${
        highlighted ? "border-indigo-500 ring-1 ring-indigo-500" : "border-zinc-200"
      }`}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
          {plan.kind === "subscription" ? "Subscription" : "One-time"}
        </span>
      </div>
      <p className="mt-2 text-sm text-zinc-600">{plan.description}</p>
      <p className="mt-6 text-3xl font-semibold tracking-tight">{plan.displayPrice}</p>
      <ul className="mt-6 space-y-2 text-sm text-zinc-700">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-2">
            <span aria-hidden className="text-indigo-600">
              &#10003;
            </span>
            {feature}
          </li>
        ))}
      </ul>
      <div className="mt-8 flex-1" />
      <PlanAction plan={plan} action={action} />
    </div>
  );
}

const buttonBase = "w-full rounded-lg px-4 py-2.5 text-sm font-medium transition-colors";

function PlanAction({ plan, action }: { plan: Plan; action: Action }) {
  if (action === "current") {
    return (
      <button type="button" disabled className={`${buttonBase} cursor-default bg-zinc-100 text-zinc-500`}>
        Current plan
      </button>
    );
  }

  if (action === "portal") {
    return (
      <form action="/api/portal" method="post">
        <button type="submit" className={`${buttonBase} border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50`}>
          Switch in billing portal
        </button>
      </form>
    );
  }

  return (
    <form action="/api/checkout" method="post">
      <input type="hidden" name="planId" value={plan.id} />
      <button type="submit" className={`${buttonBase} bg-indigo-600 text-white hover:bg-indigo-500`}>
        {plan.kind === "subscription" ? "Subscribe" : "Buy credits"}
      </button>
    </form>
  );
}
