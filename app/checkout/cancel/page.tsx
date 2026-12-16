import Link from "next/link";

export default function CheckoutCancelPage() {
  return (
    <div className="mx-auto max-w-xl text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Checkout canceled</h1>
      <p className="mt-4 text-zinc-600">You were not charged. You can pick a plan again whenever you are ready.</p>
      <Link
        href="/"
        className="mt-8 inline-block rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
      >
        Back to pricing
      </Link>
    </div>
  );
}
