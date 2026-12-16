import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleStripeWebhook, verifyStripeEvent } from "@/lib/billing/webhook";
import { MemoryBillingStore } from "@/lib/store/memory-store";
import type { BillingStore } from "@/lib/store/types";
import { makeAccount, makeCheckoutSession, makeEvent, USER_ID } from "./helpers/fixtures";

// Signature helpers are local crypto; no network calls and no real key needed.
const stripe = new Stripe("sk_test_not_a_real_key");
const SECRET = "whsec_test_secret";
const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function signedRequest(payload: string, store: BillingStore, secret = SECRET) {
  return {
    rawBody: payload,
    signature: stripe.webhooks.generateTestHeaderString({ payload, secret }),
    webhookSecret: SECRET,
    stripe,
    store,
    logger: silentLogger,
  };
}

let store: MemoryBillingStore;
let payload: string;

beforeEach(async () => {
  store = new MemoryBillingStore();
  await store.saveAccount(makeAccount());
  payload = JSON.stringify(makeEvent("checkout.session.completed", makeCheckoutSession(), { id: "evt_signed" }));
});

describe("verifyStripeEvent", () => {
  it("returns the parsed event for a valid signature", () => {
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    const result = verifyStripeEvent(stripe, payload, header, SECRET);
    expect(result.ok && result.event.id).toBe("evt_signed");
  });

  it("rejects a missing signature header", () => {
    expect(verifyStripeEvent(stripe, payload, null, SECRET)).toEqual({
      ok: false,
      error: "Missing Stripe-Signature header",
    });
  });

  it("rejects a malformed signature header", () => {
    expect(verifyStripeEvent(stripe, payload, "not-a-signature", SECRET).ok).toBe(false);
  });
});

describe("handleStripeWebhook", () => {
  it("returns 400 and changes nothing when the signature is missing", async () => {
    const response = await handleStripeWebhook({ ...signedRequest(payload, store), signature: null });
    expect(response.status).toBe(400);
    expect((await store.getAccount(USER_ID))?.credits).toBe(0);
  });

  it("returns 400 when signed with a different secret", async () => {
    const response = await handleStripeWebhook(signedRequest(payload, store, "whsec_attacker"));
    expect(response.status).toBe(400);
    expect(await store.hasProcessedEvent("evt_signed")).toBe(false);
  });

  it("returns 400 when the body was modified after signing", async () => {
    const request = signedRequest(payload, store);
    const tampered = payload.replace('"credits":"100"', '"credits":"100000"');
    expect(tampered).not.toBe(payload);
    const response = await handleStripeWebhook({ ...request, rawBody: tampered });
    expect(response.status).toBe(400);
    expect((await store.getAccount(USER_ID))?.credits).toBe(0);
  });

  it("returns 400 when the body was re-serialized (why the raw body matters)", async () => {
    const request = signedRequest(JSON.stringify(JSON.parse(payload), null, 2), store);
    const reserialized = JSON.stringify(JSON.parse(request.rawBody));
    const response = await handleStripeWebhook({ ...request, rawBody: reserialized });
    expect(response.status).toBe(400);
  });

  it("returns 200 and applies a correctly signed event", async () => {
    const response = await handleStripeWebhook(signedRequest(payload, store));
    expect(response).toEqual({ status: 200, body: { received: true, outcome: "applied" } });
    expect((await store.getAccount(USER_ID))?.credits).toBe(100);
  });

  it("returns 200 for a redelivered event without applying it twice", async () => {
    await handleStripeWebhook(signedRequest(payload, store));
    const second = await handleStripeWebhook(signedRequest(payload, store));
    expect(second).toEqual({ status: 200, body: { received: true, outcome: "duplicate" } });
    expect((await store.getAccount(USER_ID))?.credits).toBe(100);
  });

  it("returns 500 when processing fails so Stripe retries, and the retry succeeds", async () => {
    const failingStore = new MemoryBillingStore();
    await failingStore.saveAccount(makeAccount());
    const transactionSpy = vi.spyOn(failingStore, "transaction").mockRejectedValueOnce(new Error("database down"));

    const first = await handleStripeWebhook(signedRequest(payload, failingStore));
    expect(first.status).toBe(500);
    expect(await failingStore.hasProcessedEvent("evt_signed")).toBe(false);

    transactionSpy.mockRestore();
    const retry = await handleStripeWebhook(signedRequest(payload, failingStore));
    expect(retry.status).toBe(200);
    expect((await failingStore.getAccount(USER_ID))?.credits).toBe(100);
  });

  it("rolls back partial writes when processing throws mid-transaction", async () => {
    const original = store.transaction.bind(store);
    vi.spyOn(store, "transaction").mockImplementationOnce((fn) =>
      original(async (tx) => {
        await fn(tx);
        throw new Error("crash after writes");
      }),
    );

    expect((await handleStripeWebhook(signedRequest(payload, store))).status).toBe(500);
    expect((await store.getAccount(USER_ID))?.credits).toBe(0);
    expect(await store.hasProcessedEvent("evt_signed")).toBe(false);
  });
});
