/**
 * Environment access helpers.
 *
 * Every value is read lazily, inside the function that needs it, never at module
 * load time. That keeps `next build` working without any Stripe keys and makes a
 * missing variable fail loudly at the exact request that needs it.
 */

export class MissingEnvError extends Error {
  constructor(public readonly variable: string) {
    super(`Missing required environment variable ${variable}. Copy .env.example to .env.local and fill it in.`);
    this.name = "MissingEnvError";
  }
}

export function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function requireEnv(name: string): string {
  const value = readEnv(name);
  if (!value) throw new MissingEnvError(name);
  return value;
}

/** Variables the app needs before checkout, the portal, and webhooks can work. */
export const REQUIRED_STRIPE_ENV = [
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRICE_CREDITS",
  "STRIPE_PRICE_PRO_MONTHLY",
  "STRIPE_PRICE_PRO_YEARLY",
] as const;

export function getMissingStripeEnv(): string[] {
  return REQUIRED_STRIPE_ENV.filter((name) => !readEnv(name));
}

/**
 * Public base URL used to build Checkout and Portal return URLs.
 * Falls back to the incoming request's origin, which is fine locally but can be
 * wrong behind some proxies, so set APP_URL in production.
 */
export function getAppUrl(request: Request): string {
  const configured = readEnv("APP_URL");
  return (configured ?? new URL(request.url).origin).replace(/\/+$/, "");
}
