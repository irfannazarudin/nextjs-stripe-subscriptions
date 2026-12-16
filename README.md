# Next.js Stripe Subscriptions Starter

A Next.js App Router starter that handles Stripe payments correctly: one-time purchases, recurring subscriptions, signature-verified idempotent webhooks, and the Stripe Customer Portal, with the billing logic in pure functions that have unit tests.

[![CI](https://github.com/irfannazarudin/nextjs-stripe-subscriptions/actions/workflows/ci.yml/badge.svg)](https://github.com/irfannazarudin/nextjs-stripe-subscriptions/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![Pricing page of the starter, with monthly and yearly subscription plans and a one-time credit pack](docs/pricing.png)

## Features

- **One-time payments** with Stripe Checkout: a 100-credit pack granted once the payment is confirmed. Delayed payment methods are handled through `checkout.session.async_payment_succeeded`.
- **Subscriptions** with Stripe Checkout: monthly and yearly plans, limited to one subscription per user.
- **A webhook handler built for production**:
  - verifies the `Stripe-Signature` header against the raw request body
  - is idempotent: each event id is applied once, even when the same event arrives twice at the same moment
  - ignores stale events that arrive out of order
  - returns 500 on failure so Stripe retries, and rolls back any partial writes
- **Stripe Customer Portal** for updating payment methods, switching plans, viewing invoices, and cancelling.
- **Pluggable persistence**: a small `BillingStore` interface with in-memory and JSON-file implementations, so the app runs without a database. Postgres or Firestore can replace them.
- **Pure, tested business logic**: webhook event to state change is a set of pure reducers, with 70+ Vitest tests.
- **Builds without keys**: environment variables are read lazily, so `next build` works in CI without any secrets.
- **Clean UI** built with Tailwind CSS: pricing, checkout success and cancel pages, and an account page with the current plan and credits.
- **Setup script** that creates the matching test-mode Products and Prices and prints the env lines to paste.

Stack: Next.js 16 (App Router), React 19, TypeScript 6, Tailwind CSS 4, Stripe Node SDK 23 (API version `2026-11-18.endive`), Vitest 5.

> **There is no authentication.** Every visitor acts as the same demo user (`DEMO_USER_ID`, default `demo-user`). This keeps the starter focused on payments. To plug in your auth provider, replace one function. See [Authentication](#authentication).

## How it works

Access is granted only by the webhook. Neither the browser nor the success redirect can grant anything.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App as Next.js app
    participant Stripe
    participant Store as BillingStore

    User->>App: POST /api/checkout (planId)
    App->>Stripe: Create Customer (first purchase only)
    App->>Store: Save stripeCustomerId for the user
    App->>Stripe: Create Checkout Session (customer, price, userId metadata)
    App-->>User: 303 redirect to Stripe Checkout
    User->>Stripe: Pay on the Stripe-hosted page
    Stripe-->>User: Redirect to /checkout/success (shows state, grants nothing)
    Stripe->>App: POST /api/webhooks/stripe (signed event)
    App->>App: Verify signature against the raw body
    App->>Store: Transaction: skip if event id seen, apply change, record event id
    App-->>Stripe: 200 (or 500 so Stripe retries)
    User->>App: GET /account
    App->>Store: Read plan and credits
```

Handled events:

| Event                                      | Effect                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `checkout.session.completed`               | Payment mode: grant credits if paid. Subscription mode: start tracking it.   |
| `checkout.session.async_payment_succeeded` | Grant credits for delayed payment methods.                                   |
| `customer.subscription.created`            | Sync status, price, interval, period end, cancellation.                      |
| `customer.subscription.updated`            | Same as created. Covers renewals, plan switches, cancellations, `past_due`.  |
| `customer.subscription.deleted`            | Mark the subscription `canceled` and clear payment-failure flags.            |
| `invoice.paid`                             | Extend the paid-through date and clear payment-failure flags.                |
| `invoice.payment_failed`                   | Flag the account and record the next retry date so the UI can warn the user. |

Every other event type is acknowledged with 200 and ignored.

## Getting started

### Prerequisites

- Node.js 22.18 or newer (24 recommended; `.nvmrc` included)
- A Stripe account, used in **test mode**
- The [Stripe CLI](https://docs.stripe.com/stripe-cli), to forward webhooks to your machine

### 1. Install

```bash
git clone https://github.com/irfannazarudin/nextjs-stripe-subscriptions.git
cd nextjs-stripe-subscriptions
npm install
cp .env.example .env.local
```

### 2. Add your test secret key

In the Stripe Dashboard (test mode), go to **Developers > API keys** and copy the secret key into `.env.local`:

```bash
STRIPE_SECRET_KEY=sk_test_...
```

### 3. Create Products and Prices

**Option A: setup script (recommended).** It creates a "Pro" product with monthly ($15) and yearly ($150) prices and a "100 Credits" product ($9 one-time). You can run it again safely: it finds existing objects by fixed product id and price lookup key. It refuses to run with a live key.

```bash
npm run stripe:setup
```

Copy the three `STRIPE_PRICE_*` lines it prints into `.env.local`.

**Option B: Stripe CLI.**

```bash
stripe products create --name="Pro"
stripe prices create --product=prod_... --unit-amount=1500 --currency=usd -d "recurring[interval]=month"
stripe prices create --product=prod_... --unit-amount=15000 --currency=usd -d "recurring[interval]=year"

stripe products create --name="100 Credits"
stripe prices create --product=prod_... --unit-amount=900 --currency=usd
```

**Option C: Dashboard.** Create the same products under **Product catalog**, then copy each price id (`price_...`).

If you change amounts, update `displayPrice` in [`lib/plans.ts`](lib/plans.ts) to match. Stripe decides what is charged; `displayPrice` only controls what the pricing page shows.

### 4. Activate the Customer Portal

In test mode, open **Settings > Billing > Customer portal** and save the configuration once. To let users switch plans in the portal, add both Pro prices to the portal's product catalog there.

### 5. Forward webhooks locally

```bash
stripe login
npm run stripe:listen
# same as: stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

The CLI prints a signing secret. Put it in `.env.local`:

```bash
STRIPE_WEBHOOK_SECRET=whsec_...
```

Keep this terminal open while you test.

### 6. Run the app

```bash
npm run dev
```

Open http://localhost:3000, pick a plan, and pay with the test card `4242 4242 4242 4242` (any future expiry, any CVC). The success page refreshes until the webhook updates your account. To see exactly what the webhooks wrote, open `.data/billing-store.json`.

Other things to try:

- Open **Account > Manage billing**, cancel the subscription, and watch the status change after the `customer.subscription.updated` event.
- Use the test card `4000 0000 0000 9995` to see a declined payment.
- Use [test clocks](https://docs.stripe.com/billing/testing/test-clocks) to simulate renewals and failed renewal payments.
- `stripe trigger invoice.paid` checks that delivery and verification work. Triggered events use new customers that no user owns, so the log shows them as `ignored`. That is the intended behavior.

## Environment variables

All variables are read at request time, never at build time. See [`.env.example`](.env.example).

| Variable                   | Required | Default                    | Description                                                                         |
| -------------------------- | -------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`        | Yes      |                            | Stripe secret key (`sk_test_...` in development). Used only on the server.          |
| `STRIPE_WEBHOOK_SECRET`    | Yes      |                            | Webhook signing secret (`whsec_...`) from `stripe listen` or the Dashboard endpoint. |
| `STRIPE_PRICE_PRO_MONTHLY` | Yes      |                            | Price id for the monthly subscription.                                              |
| `STRIPE_PRICE_PRO_YEARLY`  | Yes      |                            | Price id for the yearly subscription.                                               |
| `STRIPE_PRICE_CREDITS`     | Yes      |                            | Price id for the one-time credit pack.                                              |
| `APP_URL`                  | No       | Request origin             | Public base URL for Checkout and Portal return URLs. Set this in production.        |
| `BILLING_STORE`            | No       | `file`                     | `file` (JSON file, survives restarts) or `memory` (lost on restart).                |
| `BILLING_STORE_PATH`       | No       | `.data/billing-store.json` | File path used by the file store, relative to the project root.                     |
| `DEMO_USER_ID`             | No       | `demo-user`                | Id of the single demo user.                                                         |

No publishable key is needed: the browser is redirected to Stripe-hosted Checkout from the server.

## Project structure

```text
app/
  api/
    checkout/route.ts          POST: create Customer if needed + Checkout Session, 303 to Stripe
    portal/route.ts            POST: create Customer Portal session, 303 to Stripe
    webhooks/stripe/route.ts   POST: read raw body + signature, delegate to handleStripeWebhook
  account/page.tsx             Current plan, status, renewal date, credits, "Manage billing"
  checkout/success/page.tsx    Post-checkout page; shows store state and auto-refreshes
  checkout/cancel/page.tsx     Checkout cancelled
  page.tsx                     Pricing page
  layout.tsx, globals.css
components/                    PlanCard, StatusBadge, Notice, AutoRefresh, SiteHeader
lib/
  billing/
    reducers.ts                Pure state transitions per event type (no I/O)
    process-event.ts           Event routing, account lookup, idempotent transaction
    webhook.ts                 Signature verification + framework-agnostic request handler
    checkout.ts                Checkout Session params builder, ensureStripeCustomer
    types.ts                   BillingAccount, SubscriptionState, access helpers
  store/
    types.ts                   BillingStore interface (the persistence contract)
    snapshot-store.ts          Shared transactional base for the demo stores
    memory-store.ts            In-memory implementation
    file-store.ts              JSON file implementation (atomic writes)
    index.ts                   getBillingStore(): choose the implementation here
  auth.ts                      getCurrentUserId(): demo user; replace with real auth
  env.ts                       Lazy env access, APP_URL resolution
  plans.ts                     Plan catalog mapped to Stripe Price ids
  stripe.ts                    Lazy Stripe client pinned to the SDK's API version
  format.ts, http.ts
scripts/setup-stripe.mts       Creates test-mode Products and Prices
tests/                         Vitest: reducers, event processing, webhooks, stores, checkout
```

## Scripts

| Command                 | Description                                            |
| ----------------------- | ------------------------------------------------------ |
| `npm run dev`           | Start the dev server                                   |
| `npm run build`         | Production build (needs no Stripe keys)                |
| `npm start`             | Serve the production build                             |
| `npm run lint`          | ESLint (Next.js core-web-vitals + TypeScript rules)    |
| `npm run typecheck`     | `tsc --noEmit`                                         |
| `npm test`              | Run the Vitest suite once                              |
| `npm run test:watch`    | Vitest in watch mode                                   |
| `npm run stripe:setup`  | Create test-mode Products and Prices, print env lines  |
| `npm run stripe:listen` | Forward Stripe webhooks to the local dev server        |

## Testing

```bash
npm test
```

The tests make no network calls and need no Stripe account. They cover:

- **Signature verification**: missing header, malformed header, wrong secret, tampered body, and a re-serialized body all return 400 and change nothing.
- **Idempotency**: a redelivered event is applied once. Two concurrent deliveries of the same event are applied once. Concurrent different events do not lose updates.
- **Failure and retry**: a processing error returns 500, records nothing, rolls back partial writes, and the retry then succeeds.
- **Each event type**: credits granted only when paid; async payments; subscription start, update, cancellation, and deletion; `invoice.paid` extending the paid-through date; `invoice.payment_failed` flagging the account.
- **Ordering**: stale events are ignored, and a late event about an old subscription cannot overwrite the live one.
- **Store contract**: both stores pass the same tests, including atomic transactions and serialized read-modify-write.

Signed payloads are generated with `stripe.webhooks.generateTestHeaderString`, so the real verification code runs in the tests.

## Taking it to production

### Database

The JSON file store is for local development. It is not safe across several server instances, and serverless platforms have read-only or temporary filesystems. To use a real database, implement [`BillingStore`](lib/store/types.ts) and return your implementation from `getBillingStore()` in [`lib/store/index.ts`](lib/store/index.ts). Nothing else changes.

The important part is `transaction()`. The check for a seen event id, the state change, and the insert of that event id must be atomic.

**Postgres** (any client or ORM):

```sql
create table billing_accounts (
  user_id               text primary key,
  stripe_customer_id    text unique,
  credits               integer not null default 0,
  subscription          jsonb,
  payment_failed        boolean not null default false,
  next_payment_attempt  bigint,
  updated_at            timestamptz not null default now()
);

create table processed_stripe_events (
  event_id      text primary key,
  processed_at  timestamptz not null default now()
);
```

Implement `transaction()` with `BEGIN ... COMMIT`, lock the account row with `SELECT ... FOR UPDATE`, and let the primary key on `processed_stripe_events` reject a racing duplicate: the duplicate's transaction rolls back and Stripe's retry then sees it as processed.

**Firestore**: store accounts in `billingAccounts/{userId}` with a `stripeCustomerId` field (query it with `where`), and processed events in `stripeEvents/{eventId}`. Implement `transaction()` with `runTransaction`. Read the event document and the account inside the transaction, then write both. Firestore retries the transaction on contention, so the same event cannot be applied twice.

### Authentication

Replace `getCurrentUserId()` in [`lib/auth.ts`](lib/auth.ts) with a lookup of the signed-in user from your auth provider's session, and return that user's stable id. The checkout and portal routes then act for the real user. Also:

- Reject unauthenticated requests to `/api/checkout` and `/api/portal`, and to the account page.
- Do not protect `/api/webhooks/stripe` with your auth. Stripe cannot sign in. The signature check is what authenticates it.
- If users can sign up with an email, pass it to `stripe.customers.create` so receipts reach them.

### Webhook endpoint

- In the Dashboard (**Developers > Webhooks**), add an endpoint at `https://your-domain/api/webhooks/stripe`. Subscribe it to exactly the event types in `HANDLED_EVENT_TYPES` ([`lib/billing/process-event.ts`](lib/billing/process-event.ts)).
- Set the endpoint's API version to `2026-11-18.endive`, the version the SDK and the types in this repo are pinned to. Event payloads use the endpoint's API version, not your code's.
- Use that endpoint's own signing secret as `STRIPE_WEBHOOK_SECRET` in production. It is different from the `stripe listen` secret.

### Retries and timeouts

- Stripe treats any non-2xx response or timeout as a failure and retries. In live mode it retries with exponential backoff for up to three days. In test mode it retries fewer times over a shorter period. This app returns 500 on processing errors on purpose, so retries are safe because handling is idempotent.
- Respond quickly. If you add slow work (emails, provisioning external systems), record the event and do the work from a background job or queue.
- Failed deliveries are listed on the endpoint's page in the Dashboard and can be resent from there.
- If your endpoint was down for longer than the retry window, run a reconciliation job that lists subscriptions from the API and re-syncs them.

### Test mode vs live mode

- Test and live mode are separate. API keys, Products, Prices, Customers, webhook endpoints, and signing secrets all differ. A test price id does not exist in live mode.
- Create the live Products and Prices, a live webhook endpoint, and a live Customer Portal configuration. Then set all five Stripe variables to their live values in your production environment only.
- `npm run stripe:setup` refuses live keys on purpose. Create live catalog objects deliberately.
- Set `APP_URL` to your public URL.

## Common pitfalls

**Parsing the body before verifying the signature.** Stripe signs the exact bytes it sends. If you call `request.json()` and then `JSON.stringify` the result, whitespace or key order can change and verification fails, or a framework may have consumed the body already. The route reads `await request.text()` and passes that string to `constructEvent`. One test re-serializes a valid payload and shows it is rejected.

**Assuming each event arrives exactly once.** Stripe delivers at least once. Network timeouts, retries, and your own 500s cause redeliveries, sometimes at the same moment. Without deduplication, one payment grants credits twice. This app records each event id in the same transaction as the state change and skips ids it has already seen.

**Trusting the success redirect.** The `success_url` is just a browser navigation. A user can open it without paying, reload it, or never reach it because they closed the tab after paying. Only grant access from verified webhooks. The success page here only reads the store and refreshes.

**Assuming events arrive in order.** `customer.subscription.updated` can arrive before `checkout.session.completed`, and an old update can arrive after a newer one. The reducers compare each event's `created` time with the last applied one, ignore stale events, and never let a late event about an old subscription replace the live one.

**Not being able to map an event to a user.** If you let Checkout create the Customer, the first webhooks can arrive before you know which user it belongs to. This app creates the Customer first, saves the id, and also puts `userId` in `client_reference_id` and in subscription and payment metadata as a fallback.

**API version mismatch.** Field locations change between API versions. For example, in current versions the billing period is on subscription items (`items.data[].current_period_end`), and an invoice's subscription is at `invoice.parent.subscription_details.subscription`. Pin the SDK's API version in code (see [`lib/stripe.ts`](lib/stripe.ts)) and on your webhook endpoint.

**Instantiating Stripe at import time.** `new Stripe(process.env.STRIPE_SECRET_KEY)` at module scope makes `next build` fail without secrets. Here the client and all env vars are created lazily inside request handlers.

**Letting users subscribe twice.** Checkout does not stop a customer from starting a second subscription. The checkout route sends users who already have a subscription to the account page. Plan changes go through the Customer Portal.

**Forgetting the Customer Portal configuration.** Creating a portal session fails until the portal is saved once in the Dashboard. You must do this separately in test and in live mode.

## Customizing

- **Plans**: edit [`lib/plans.ts`](lib/plans.ts). Add an entry with a new `priceEnvVar`, add that variable to `.env.example`, and the pricing page and checkout pick it up.
- **Access policy**: `ACCESS_STATUSES` in [`lib/billing/types.ts`](lib/billing/types.ts) decides which subscription statuses grant access. Add `past_due` if you want a grace period.
- **More events**: add a reducer in [`lib/billing/reducers.ts`](lib/billing/reducers.ts), route it in [`lib/billing/process-event.ts`](lib/billing/process-event.ts), and add a test.

## License

[MIT](LICENSE) © 2026 Muhammad Irfan Nazarudin
