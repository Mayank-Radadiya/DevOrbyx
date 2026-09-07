import { and, eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { db, orgs, repos, runs } from "@/db";
import { logAuditAction } from "@/lib/audit-logger";
import { provisionOrgKey, revokeOrgKey } from "@/lib/litellm-admin";
import { getStripeClient } from "@/lib/stripe";
import { signalRunWorkflow } from "@/lib/temporal";
import {
  deriveWebhookDeliveryId,
  isWebhookDeliveryProcessed,
  recordWebhookDelivery,
  tryAcquireWebhookDelivery,
} from "@/lib/webhook-dedup";

export const dynamic = "force-dynamic";

// UUID guard for checkout client_reference_id (org id). Non-UUID values fall
// back to customer-id lookup instead of erroring the UUID-keyed UPDATE.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUBSCRIPTION_TERMINAL_STATUSES = new Set([
  "canceled",
  "unpaid",
  "incomplete_expired",
  "paused",
]);

/**
 * POST /api/webhooks/stripe
 *
 * Stripe webhook receiver for billing lifecycle events (Epic 8).
 *
 * Requirements & Security:
 * 1. Raw Body Processing: Reads `req.text()` directly before parsing — required for signature verification.
 * 2. Signature Verification: Validates the `stripe-signature` header via `stripe.webhooks.constructEvent`.
 * 3. Deduplication (Task 159, reuses Task 154 utility): Stripe retries share the
 *    same `event.id`, so the delivery key is `stripe:<event.id>` (body-hash
 *    fallback). Verified events are claimed atomically via Redis; duplicates
 *    return 200 without touching the database.
 * 4. Idempotent-friendly updates: Handlers perform straightforward org UPDATEs keyed on Stripe IDs,
 *    safe under out-of-order delivery (latest event wins, no FK/null violations).
 *
 * Note: The orgs table has no billing_status column, so subscription status maps onto `plan`
 * (active/trialing → "pro", terminal → "free", transitional statuses like past_due are logged only).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const signature = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  // 1. Signature header + configured webhook secret check
  if (!signature || !secret) {
    console.warn("[Stripe Webhook Rejected] reason=missing_signature");
    return NextResponse.json(
      { error: "Webhook Error: Missing stripe-signature header" },
      { status: 400 }
    );
  }

  // 2. Read raw request body as string (must happen before any JSON parsing)
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    console.warn("[Stripe Webhook Rejected] reason=body_read_failure");
    return NextResponse.json(
      { error: "Webhook Error: Failed to read request body" },
      { status: 400 }
    );
  }

  // 3. Verify signature and construct the event.
  // constructEventAsync is required by the SDK's default SubtleCrypto provider
  // (sync constructEvent throws in runtimes without a Node crypto provider).
  let event: Stripe.Event;
  try {
    event = await getStripeClient().webhooks.constructEventAsync(rawBody, signature, secret);
  } catch (err) {
    console.warn(`[Stripe Webhook Rejected] reason=invalid_signature error=${String(err)}`);
    return NextResponse.json(
      { error: `Webhook Error: ${err instanceof Error ? err.message : "Invalid signature"}` },
      { status: 400 }
    );
  }

  console.log(`[Stripe Webhook Accepted] event=${event.type} id=${event.id}`);

  // 3.5. Deduplication: Stripe retries reuse the same event.id, so claim it
  // atomically. Duplicates are acknowledged without touching the database.
  const deliveryId =
    typeof event.id === "string" && event.id.length > 0
      ? `stripe:${event.id}`
      : deriveWebhookDeliveryId(null, rawBody);
  if (await isWebhookDeliveryProcessed(deliveryId)) {
    console.log(`[Stripe Webhook Skipped] duplicate delivery=${deliveryId} event=${event.type}`);
    return NextResponse.json({ received: true, status: "duplicate", deliveryId }, { status: 200 });
  }
  const acquired = await tryAcquireWebhookDelivery(deliveryId);
  if (!acquired) {
    console.log(
      `[Stripe Webhook Skipped] concurrent duplicate delivery=${deliveryId} event=${event.type}`
    );
    return NextResponse.json({ received: true, status: "duplicate", deliveryId }, { status: 200 });
  }

  // 4. Dispatch by event type; processing errors return 500 so Stripe retries delivery.
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        await handleCheckoutSessionCompleted(event.data.object);
        break;
      }
      case "customer.subscription.updated": {
        await handleSubscriptionUpdated(event.data.object);
        break;
      }
      case "customer.subscription.deleted": {
        await handleSubscriptionDeleted(event.data.object);
        break;
      }
      default:
        // Unhandled event types are acknowledged with 200 so Stripe stops retrying.
        console.warn(`[Stripe Webhook Unhandled] event=${event.type}`);
    }
  } catch (err) {
    console.error(`[Stripe Webhook Processing Failed] event=${event.type} error=${String(err)}`);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }

  await recordWebhookDelivery(deliveryId);
  return NextResponse.json({ received: true }, { status: 200 });
}

async function findOrgIdByStripeCustomer(stripeCustomerId: string): Promise<string | null> {
  const rows = await db
    .select({ id: orgs.id })
    .from(orgs)
    .where(eq(orgs.stripeCustomerId, stripeCustomerId))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function handleCheckoutSessionCompleted(session: Stripe.Checkout.Session): Promise<void> {
  const customerId = typeof session.customer === "string" ? session.customer : null;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;

  // Preferred path: checkout API sets client_reference_id to the org id server-side.
  // Guarded as a UUID: a non-UUID value must not reach the UUID-keyed UPDATE
  // (would error → 500 → Stripe retry storm), so fall through to lookup.
  const rawRef = session.client_reference_id;
  let orgId = typeof rawRef === "string" && UUID_RE.test(rawRef) ? rawRef : null;

  // Fallback: locate the org by its Stripe customer id when client_reference_id is absent.
  if (!orgId && customerId) {
    orgId = await findOrgIdByStripeCustomer(customerId);
  }

  if (!orgId) {
    console.warn("[Stripe Webhook Skipped] event=checkout.session.completed reason=org_not_found");
    return;
  }

  await db
    .update(orgs)
    .set({
      plan: "pro",
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      updatedAt: new Date(),
    })
    .where(eq(orgs.id, orgId));

  // Record audit log (System action with actorId = null)
  await logAuditAction({
    orgId,
    actorId: null,
    action: "billing.upgraded",
    targetType: "organization",
    targetId: orgId,
    metadata: {
      plan: "pro",
      event: "checkout.session.completed",
    },
  });

  // Task 161: provision LiteLLM virtual key + auto-resume budget-paused runs.
  await provisionOrgKey(orgId, "pro").catch((err) =>
    console.warn(`[Stripe Webhook] provisionOrgKey failed org=${orgId} error=${String(err)}`)
  );
  await resumePausedRuns(orgId);
}

/** Tasks 161/162: on upgrade, resume runs paused for budget so spend continues on the new key. */
async function resumePausedRuns(orgId: string): Promise<void> {
  let paused: { id: string; temporalWorkflowId: string | null }[];
  try {
    paused = await db
      .select({ id: runs.id, temporalWorkflowId: runs.temporalWorkflowId })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(repos.orgId, orgId), eq(runs.status, "paused_budget_exceeded")))
      .limit(50);
  } catch (err) {
    console.warn(
      `[Stripe Webhook] resumePausedRuns lookup failed org=${orgId} error=${String(err)}`
    );
    return;
  }
  for (const row of paused) {
    try {
      await signalRunWorkflow(row.temporalWorkflowId || row.id, "resume_run", "stripe-webhook");
      await db
        .update(runs)
        .set({ status: "executing", updatedAt: new Date() })
        .where(eq(runs.id, row.id));
      await logAuditAction({
        orgId,
        actorId: null,
        action: "run.resumed",
        targetType: "run",
        targetId: row.id,
        metadata: { resumedBy: "stripe-webhook", previousStatus: "paused_budget_exceeded" },
      });
    } catch (err) {
      console.warn(`[Stripe Webhook] auto-resume failed run=${row.id} error=${String(err)}`);
    }
  }
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : null;
  if (!customerId) {
    console.warn(
      "[Stripe Webhook Skipped] event=customer.subscription.updated reason=missing_customer"
    );
    return;
  }

  const orgId = await findOrgIdByStripeCustomer(customerId);
  if (!orgId) {
    console.warn(
      "[Stripe Webhook Skipped] event=customer.subscription.updated reason=org_not_found"
    );
    return;
  }

  if (subscription.status === "active" || subscription.status === "trialing") {
    // Persist subscription id too so an updated-before-checkout ordering still
    // converges (the delayed checkout overwrites with the same values).
    await db
      .update(orgs)
      .set({ plan: "pro", stripeSubscriptionId: subscription.id, updatedAt: new Date() })
      .where(eq(orgs.id, orgId));

    // Record audit log (System action)
    await logAuditAction({
      orgId,
      actorId: null,
      action: "billing.upgraded",
      targetType: "organization",
      targetId: orgId,
      metadata: {
        plan: "pro",
        status: subscription.status,
      },
    });

    // Task 161: (re)provision virtual key + auto-resume paused runs on upgrade.
    await provisionOrgKey(orgId, "pro").catch((err) =>
      console.warn(`[Stripe Webhook] provisionOrgKey failed org=${orgId} error=${String(err)}`)
    );
    await resumePausedRuns(orgId);
  } else if (SUBSCRIPTION_TERMINAL_STATUSES.has(subscription.status)) {
    await db
      .update(orgs)
      .set({ plan: "free", stripeSubscriptionId: null, updatedAt: new Date() })
      .where(eq(orgs.id, orgId));

    // Task 161: teardown virtual key on downgrade.
    await revokeOrgKey(orgId).catch((err) =>
      console.warn(`[Stripe Webhook] revokeOrgKey failed org=${orgId} error=${String(err)}`)
    );

    // Record audit log (System action)
    await logAuditAction({
      orgId,
      actorId: null,
      action: "billing.downgraded",
      targetType: "organization",
      targetId: orgId,
      metadata: {
        plan: "free",
        status: subscription.status,
      },
    });
  } else {
    // Transitional statuses (past_due, incomplete) intentionally leave the plan unchanged.
    console.warn(
      `[Stripe Webhook Ignored Status] event=customer.subscription.updated status=${subscription.status}`
    );
  }
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : null;
  if (!customerId) {
    console.warn(
      "[Stripe Webhook Skipped] event=customer.subscription.deleted reason=missing_customer"
    );
    return;
  }

  const orgId = await findOrgIdByStripeCustomer(customerId);
  if (!orgId) {
    console.warn(
      "[Stripe Webhook Skipped] event=customer.subscription.deleted reason=org_not_found"
    );
    return;
  }

  await db
    .update(orgs)
    .set({ plan: "free", stripeSubscriptionId: null, updatedAt: new Date() })
    .where(eq(orgs.id, orgId));

  // Task 161: teardown virtual key on cancellation.
  await revokeOrgKey(orgId).catch((err) =>
    console.warn(`[Stripe Webhook] revokeOrgKey failed org=${orgId} error=${String(err)}`)
  );

  // Record audit log (System action)
  await logAuditAction({
    orgId,
    actorId: null,
    action: "billing.downgraded",
    targetType: "organization",
    targetId: orgId,
    metadata: {
      plan: "free",
      reason: "subscription_deleted",
    },
  });
}
