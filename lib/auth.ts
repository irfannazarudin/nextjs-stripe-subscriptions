import { readEnv } from "./env";

/**
 * DEMO ONLY: there is no authentication in this starter.
 *
 * Every visitor acts as the same user, whose id comes from DEMO_USER_ID (default
 * "demo-user"). In a real app, replace this function with a lookup of the signed-in
 * user from your auth provider's session and return its stable id. Everything else
 * (checkout, portal, webhooks, store) is already keyed by that id.
 */
export async function getCurrentUserId(): Promise<string> {
  return readEnv("DEMO_USER_ID") ?? "demo-user";
}
