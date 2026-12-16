"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-renders the current server component tree every few seconds so the page
 * picks up state written by the webhook shortly after the Checkout redirect.
 */
export function AutoRefresh({ intervalMs = 2000, maxRefreshes = 15 }: { intervalMs?: number; maxRefreshes?: number }) {
  const router = useRouter();

  useEffect(() => {
    let count = 0;
    const id = setInterval(() => {
      count += 1;
      router.refresh();
      if (count >= maxRefreshes) clearInterval(id);
    }, intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs, maxRefreshes]);

  return null;
}
