import { formatStatus } from "@/lib/format";

const STYLES: Record<string, string> = {
  active: "bg-emerald-100 text-emerald-800",
  trialing: "bg-sky-100 text-sky-800",
  past_due: "bg-amber-100 text-amber-800",
  unpaid: "bg-rose-100 text-rose-800",
  incomplete: "bg-amber-100 text-amber-800",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
        STYLES[status] ?? "bg-zinc-200 text-zinc-700"
      }`}
    >
      {formatStatus(status)}
    </span>
  );
}
