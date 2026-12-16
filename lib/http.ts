import { NextResponse } from "next/server";
import { getAppUrl } from "./env";

/**
 * 303 redirect relative to the app's base URL. 303 makes the browser follow a
 * form POST with a GET, which is what we want after submitting a form.
 */
export function redirectTo(request: Request, pathname: string, params: Record<string, string> = {}): NextResponse {
  const url = new URL(pathname, `${getAppUrl(request)}/`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return NextResponse.redirect(url, 303);
}
