import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Next.js Stripe Subscriptions Starter",
  description: "One-time payments, subscriptions, verified idempotent webhooks, and the Stripe Customer Portal.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <div className="bg-zinc-900 px-6 py-2 text-center text-xs text-zinc-300">
          Demo app: no authentication, every visitor shares one demo user. Use Stripe test mode and the test card 4242
          4242 4242 4242.
        </div>
        <SiteHeader />
        <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">{children}</main>
        <footer className="border-t border-zinc-200 py-6 text-center text-xs text-zinc-500">
          Built with Next.js, Stripe Checkout, and the Stripe Customer Portal.
        </footer>
      </body>
    </html>
  );
}
