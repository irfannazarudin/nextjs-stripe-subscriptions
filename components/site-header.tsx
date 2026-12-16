import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="text-sm font-semibold tracking-tight text-zinc-900">
          Stripe Subscriptions Starter
        </Link>
        <nav className="flex items-center gap-6 text-sm text-zinc-600">
          <Link href="/" className="hover:text-zinc-900">
            Pricing
          </Link>
          <Link href="/account" className="hover:text-zinc-900">
            Account
          </Link>
        </nav>
      </div>
    </header>
  );
}
