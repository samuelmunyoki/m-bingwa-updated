import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { spentSoFar } from "./smsWallet";
import { PRICE_PER_PART } from "./smsPricing";

// Bulk SMS sending on the M-Bingwa built-in route. Money rules:
//  - the wallet is charged once, inside createBatch, together with creating the batch
//  - a repeat of the same requestId returns the existing batch (never a second charge)
//  - numbers we never handed to the SMS company are refunded once, inside finishBatch
//  - once the SMS company has accepted a number there is no refund
// Part sizes and limits live here (same values as the app's SmsRules). The price lives in smsPricing.ts.
const PLAIN_PART_LIMIT = 160;
const SPECIAL_PART_LIMIT = 70;
export const MAX_PARTS = 10;
const MAX_RECIPIENTS_PER_BATCH = 5000;
const LEASE_MS = 3 * 60 * 1000;

// Delivery checking: first look 1 minute after sending, then less and less often, and stop for
// good 48 hours after sending (the number then stays SENT = "no report").
const FIRST_DELIVERY_CHECK_MS = 60 * 1000;
const STOP_CHECKING_AFTER_MS = 48 * 60 * 60 * 1000;
const NEVER = Number.MAX_SAFE_INTEGER;
const nextCheckDelay = (ageMs: number): number => {
  if (ageMs < 10 * 60 * 1000) return 2 * 60 * 1000;
  if (ageMs < 60 * 60 * 1000) return 10 * 60 * 1000;
  return 60 * 60 * 1000;
};

// failureReason prefix for numbers the SMS company said no to (see abandonRemaining)
export const REJECTED_PREFIX = "Rejected: ";

// Text for a number we never handed over. Only the built-in route refunds (the wallet was charged).
const notSentText = (refunded: boolean, detail?: string) =>
  `${refunded ? "Not sent, refunded" : "Not sent"}${detail ? " (" + detail + ")" : ""}`;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const partsFor = (message: string): number => {
  if (message.length === 0) return 1;
  const special = [...message].some((c) => c.charCodeAt(0) > 0x7f) || /[\ud800-\udfff]/.test(message);
  const limit = special ? SPECIAL_PART_LIMIT : PLAIN_PART_LIMIT;
  return Math.max(1, Math.ceil(message.length / limit));
};

const PHONE_RE = /^254[17]\d{8}$/;

// Admin Promo SMS: no wallet charge, and each number has its own text. The caller checks admin.
export const insertPromoBatch = async (
  ctx: MutationCtx,
  args: {
    userId: string;
    requestId: string;
    message: string;
    parts: number;
    messages: { phone: string; text: string }[];
  }
): Promise<Id<"smsBatches">> => {
  const now = Date.now();
  const batchId = await ctx.db.insert("smsBatches", {
    userId: args.userId,
    requestId: args.requestId,
    message: args.message,
    route: "SYSTEM",
    recipients: args.messages.length,
    parts: args.parts,
    status: "QUEUED",
    delivered: 0,
    failed: 0,
    createdAt: now,
    source: "PROMO", // keeps it out of the Bulk SMS History list
  });
  for (const m of args.messages) {
    await ctx.db.insert("smsBatchMessages", {
      batchId,
      userId: args.userId,
      phone: m.phone,
      text: m.text,
      system: true,
      status: "PENDING",
      createdAt: now,
    });
  }
  await ctx.scheduler.runAfter(0, internal.actions.smsBatches.sendBatch, { batchId });
  return batchId;
};

// Check, charge and record a batch, then hand it to the background sender.
export const createBatch = internalMutation({
  args: {
    userId: v.string(),
    requestId: v.string(),
    message: v.string(),
    phones: v.array(v.string()),
    // Own-keys route: the provider the user chose. Left out = the M-Bingwa built-in route.
    provider: v.optional(v.union(v.literal("BYTEWAVE"), v.literal("TEXTSMS"))),
    // Campaign auto-reply sent as a sender-ID text: kept out of the Bulk SMS History list.
    source: v.optional(v.literal("CAMPAIGN")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    if (!args.requestId || args.requestId.length > 100) {
      return { ok: false as const, error: "Missing request ID." };
    }

    // Same tap sent twice -> same batch, no second charge.
    const existing = await ctx.db
      .query("smsBatches")
      .withIndex("by_userId_and_requestId", (q) => q.eq("userId", args.userId).eq("requestId", args.requestId))
      .first();
    if (existing) {
      const w = await ctx.db
        .query("smsWallets")
        .withIndex("by_userId", (q) => q.eq("userId", args.userId))
        .first();
      return {
        ok: true as const,
        duplicate: true,
        batchId: existing._id,
        recipients: existing.recipients,
        parts: existing.parts,
        cost: existing.cost ?? 0,
        balance: w?.balance ?? 0,
      };
    }

    if (args.message.trim().length === 0) {
      return { ok: false as const, error: "Type a message first." };
    }

    const parts = partsFor(args.message);
    if (parts > MAX_PARTS) {
      return {
        ok: false as const,
        error: `Message is too long. The most is ${MAX_PARTS} SMS parts (about ${MAX_PARTS * PLAIN_PART_LIMIT} characters, or ${MAX_PARTS * SPECIAL_PART_LIMIT} with emoji or special characters).`,
      };
    }

    const phones = [...new Set(args.phones)];
    if (phones.length === 0) {
      return { ok: false as const, error: "Add at least one number." };
    }
    if (phones.length > MAX_RECIPIENTS_PER_BATCH) {
      return {
        ok: false as const,
        error: `A batch can have at most ${MAX_RECIPIENTS_PER_BATCH.toLocaleString("en-US")} numbers. Send the rest in another batch.`,
      };
    }
    const bad = phones.find((p) => !PHONE_RE.test(p));
    if (bad) {
      return { ok: false as const, error: `"${bad.slice(0, 20)}" is not a valid Kenyan number.` };
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId))
      .first();
    if (!user) {
      return { ok: false as const, error: "User not found." };
    }
    const nowSeconds = Math.floor(now / 1000);
    const hasDays = !!user.isSubscribed && !!user.subscriptionEnds && user.subscriptionEnds > nowSeconds;
    const hasTokens = (user.tokenBalance ?? 0) > 0;
    if (!hasDays && !hasTokens) {
      return { ok: false as const, error: "An active subscription or token balance is required to use Bulk SMS." };
    }

    // Own-keys route: nothing is charged here, the user's own provider bills them.
    if (args.provider) {
      const providerRow = await ctx.db
        .query("smsProviders")
        .withIndex("by_userId_and_provider", (q) => q.eq("userId", args.userId).eq("provider", args.provider!))
        .first();
      // A Campaign reply has its own provider choice, so the Bulk SMS "active" flag does not apply to it.
      if (!providerRow || !providerRow.testPassed || (!providerRow.isActive && args.source !== "CAMPAIGN")) {
        return { ok: false as const, error: "Connect your provider and choose it for sending first." };
      }
      const ownBatchId = await ctx.db.insert("smsBatches", {
        userId: args.userId,
        requestId: args.requestId,
        message: args.message,
        route: args.provider,
        recipients: phones.length,
        parts,
        status: "QUEUED",
        delivered: 0,
        failed: 0,
        createdAt: now,
        source: args.source,
      });
      for (const phone of phones) {
        await ctx.db.insert("smsBatchMessages", {
          batchId: ownBatchId,
          userId: args.userId,
          phone,
          status: "PENDING",
          createdAt: now,
        });
      }
      await ctx.scheduler.runAfter(0, internal.actions.smsBatches.sendBatch, { batchId: ownBatchId });
      const ownWallet = await ctx.db
        .query("smsWallets")
        .withIndex("by_userId", (q) => q.eq("userId", args.userId))
        .first();
      return {
        ok: true as const,
        duplicate: false,
        batchId: ownBatchId,
        recipients: phones.length,
        parts,
        cost: 0,
        balance: ownWallet?.balance ?? 0,
      };
    }

    const cost = round2(phones.length * parts * PRICE_PER_PART);

    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    const balance = wallet?.balance ?? 0;
    if (!wallet || balance < cost) {
      return {
        ok: false as const,
        error: `Not enough wallet balance. This send costs KSh ${cost.toFixed(2)} and your balance is KSh ${balance.toFixed(2)}.`,
      };
    }
    const newBalance = round2(balance - cost);

    const batchId = await ctx.db.insert("smsBatches", {
      userId: args.userId,
      requestId: args.requestId,
      message: args.message,
      route: "BUILTIN",
      recipients: phones.length,
      parts,
      cost,
      status: "QUEUED",
      delivered: 0,
      failed: 0,
      createdAt: now,
      source: args.source,
    });
    const spentBefore = await spentSoFar(ctx, wallet, args.userId);
    await ctx.db.patch(wallet._id, { balance: newBalance, spent: round2(spentBefore + cost), updatedAt: now });
    await ctx.db.insert("smsWalletLedger", {
      userId: args.userId,
      type: "DEBIT",
      amount: cost,
      balanceAfter: newBalance,
      batchId,
      note: `Bulk SMS: ${phones.length} number(s) x ${parts} part(s)`,
      createdAt: now,
    });
    for (const phone of phones) {
      await ctx.db.insert("smsBatchMessages", {
        batchId,
        userId: args.userId,
        phone,
        status: "PENDING",
        createdAt: now,
      });
    }

    await ctx.scheduler.runAfter(0, internal.actions.smsBatches.sendBatch, { batchId });
    return {
      ok: true as const,
      duplicate: false,
      batchId,
      recipients: phones.length,
      parts,
      cost,
      balance: newBalance,
    };
  },
});

// The sender takes the batch. Only one sender can hold it at a time (the token proves it).
// Numbers a dead sender had started but never reported on are marked "unknown" here rather
// than sent again, so nobody gets the same SMS twice.
export const claimBatch = internalMutation({
  args: { batchId: v.id("smsBatches") },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (!batch || (batch.status !== "QUEUED" && batch.status !== "SENDING")) {
      return { ok: false as const };
    }
    const now = Date.now();
    if (batch.leaseUntil && batch.leaseUntil > now) {
      return { ok: false as const };
    }

    const firstPending = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "PENDING"))
      .take(60);
    let lost = 0;
    for (const m of firstPending) {
      if (m.attemptedAt) {
        await ctx.db.patch(m._id, {
          status: "FAILED",
          failureReason: "Result unknown (may have been sent)",
          updatedAt: now,
        });
        lost++;
      }
    }

    const token = `${now}-${Math.random().toString(36).slice(2)}`;
    await ctx.db.patch(args.batchId, {
      status: "SENDING",
      leaseUntil: now + LEASE_MS,
      leaseToken: token,
      failed: batch.failed + lost,
    });
    return { ok: true as const, token, message: batch.message, route: batch.route, userId: batch.userId };
  },
});

// Next small group of waiting numbers. Marks them as started so a restart never re-sends them.
export const claimNextGroup = internalMutation({
  args: { batchId: v.id("smsBatches"), token: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (!batch || batch.leaseToken !== args.token) {
      return { stale: true as const, messages: [] as { id: any; phone: string; text?: string }[] };
    }
    const now = Date.now();
    await ctx.db.patch(args.batchId, { leaseUntil: now + LEASE_MS });
    const rows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "PENDING"))
      .take(args.limit);
    for (const m of rows) {
      await ctx.db.patch(m._id, { attemptedAt: now });
    }
    return { stale: false as const, messages: rows.map((m) => ({ id: m._id, phone: m.phone, text: m.text })) };
  },
});

const outcomeValidator = v.union(
  v.literal("SENT"), // the SMS company accepted it
  v.literal("REJECTED"), // the SMS company said no (reason shown to the user, no refund)
  v.literal("NOT_SENT"), // it never reached the SMS company (refunded)
  v.literal("UNKNOWN") // no clear answer, it may have gone (no refund)
);

export const recordResults = internalMutation({
  args: {
    batchId: v.id("smsBatches"),
    token: v.string(),
    results: v.array(
      v.object({
        id: v.id("smsBatchMessages"),
        outcome: outcomeValidator,
        providerMessageId: v.optional(v.string()),
        reason: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (!batch || batch.leaseToken !== args.token) return { ok: false as const };
    const now = Date.now();
    let failed = 0;
    let notSent = 0;
    for (const r of args.results) {
      const m = await ctx.db.get(r.id);
      if (!m || m.status !== "PENDING") continue;
      if (r.outcome === "SENT") {
        await ctx.db.patch(r.id, {
          status: "SENT",
          providerMessageId: r.providerMessageId,
          // Delivery results are only looked up for our own two accounts (own-keys: later)
          nextCheckAt: batch.route === "BUILTIN" || batch.route === "SYSTEM" ? now + FIRST_DELIVERY_CHECK_MS : NEVER,
          updatedAt: now,
        });
        continue;
      }
      failed++;
      let reason: string;
      if (r.outcome === "NOT_SENT") {
        notSent++;
        reason = notSentText(batch.route === "BUILTIN", r.reason);
      } else if (r.outcome === "REJECTED") {
        reason = REJECTED_PREFIX + (r.reason ?? "refused by the SMS service");
      } else {
        reason = r.reason ?? "Result unknown (may have been sent)";
      }
      await ctx.db.patch(r.id, { status: "FAILED", failureReason: reason, updatedAt: now });
    }
    await ctx.db.patch(args.batchId, {
      failed: batch.failed + failed,
      notSent: (batch.notSent ?? 0) + notSent,
      leaseUntil: now + LEASE_MS,
    });
    return { ok: true as const };
  },
});

// The SMS service is not working for this batch (not reachable, not set up, or refusing every
// number): mark the next chunk of waiting numbers as never sent so they are refunded. If not a
// single number in the batch was accepted, the numbers it refused count as our problem too
// (e.g. a broken key), so they are refunded as well. Returns how many were still left to do.
export const abandonRemaining = internalMutation({
  args: { batchId: v.id("smsBatches"), token: v.string(), reason: v.string() },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (!batch || batch.leaseToken !== args.token) return { more: false };
    const now = Date.now();

    // Only the built-in route refunds; on the own-keys route a refusal is the user's own
    // provider talking (e.g. not enough balance) and stays as it is.
    const builtin = batch.route === "BUILTIN";
    let extra = 0;
    const anySent = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "SENT"))
      .first();
    if (builtin && !anySent) {
      const failedRows = await ctx.db
        .query("smsBatchMessages")
        .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "FAILED"))
        .take(500);
      for (const m of failedRows) {
        if (m.failureReason?.startsWith(REJECTED_PREFIX)) {
          await ctx.db.patch(m._id, {
            failureReason: notSentText(true, args.reason),
            updatedAt: now,
          });
          extra++;
        }
      }
    }

    const rows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "PENDING"))
      .take(1000);
    for (const m of rows) {
      await ctx.db.patch(m._id, {
        status: "FAILED",
        failureReason: notSentText(builtin, args.reason),
        updatedAt: now,
      });
    }
    await ctx.db.patch(args.batchId, {
      failed: batch.failed + rows.length,
      notSent: (batch.notSent ?? 0) + rows.length + extra,
      leaseUntil: now + LEASE_MS,
    });
    return { more: rows.length === 1000 };
  },
});

// Everything has been dealt with: refund the numbers we never handed over (once) and close.
export const finishBatch = internalMutation({
  args: { batchId: v.id("smsBatches"), token: v.string() },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (!batch || batch.leaseToken !== args.token) return { ok: false as const };
    if (batch.status === "COMPLETED" || batch.status === "NOT_SENT_REFUNDED") return { ok: true as const };

    const stillWaiting = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", args.batchId).eq("status", "PENDING"))
      .first();
    if (stillWaiting) return { ok: false as const };

    const now = Date.now();
    const notSent = batch.notSent ?? 0;
    let refunded = 0;
    // Only the built-in route was charged, so only it is refunded.
    if (notSent > 0 && batch.route === "BUILTIN") {
      const already = await ctx.db
        .query("smsWalletLedger")
        .withIndex("by_batchId", (q) => q.eq("batchId", args.batchId))
        .collect();
      if (!already.some((l) => l.type === "REFUND")) {
        refunded = round2(notSent * batch.parts * PRICE_PER_PART);
        const wallet = await ctx.db
          .query("smsWallets")
          .withIndex("by_userId", (q) => q.eq("userId", batch.userId))
          .first();
        const newBalance = round2((wallet?.balance ?? 0) + refunded);
        if (wallet) {
          const spentBefore = await spentSoFar(ctx, wallet, batch.userId);
          await ctx.db.patch(wallet._id, {
            balance: newBalance,
            spent: round2(Math.max(0, spentBefore - refunded)),
            updatedAt: now,
          });
        } else {
          await ctx.db.insert("smsWallets", { userId: batch.userId, balance: newBalance, updatedAt: now });
        }
        await ctx.db.insert("smsWalletLedger", {
          userId: batch.userId,
          type: "REFUND",
          amount: refunded,
          balanceAfter: newBalance,
          batchId: args.batchId,
          note: `Refund: ${notSent} number(s) never sent`,
          createdAt: now,
        });
      }
    }

    await ctx.db.patch(args.batchId, {
      status: notSent === batch.recipients && batch.route === "BUILTIN" ? "NOT_SENT_REFUNDED" : "COMPLETED",
      refunded,
      completedAt: now,
      leaseUntil: undefined,
      leaseToken: undefined,
    });
    return { ok: true as const, refunded };
  },
});

// The sender ran out of time but there is more to do: let go so the next run can take over.
export const releaseBatch = internalMutation({
  args: { batchId: v.id("smsBatches"), token: v.string() },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId);
    if (batch && batch.leaseToken === args.token) {
      await ctx.db.patch(args.batchId, { leaseUntil: undefined, leaseToken: undefined });
    }
  },
});

// The user presses Stop: every number not yet handed to the SMS company is cancelled and will be
// refunded when the sender closes the batch. Numbers already on their way are left alone.
export const cancelBatch = internalMutation({
  args: { userId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("smsBatches", args.batchId);
    const batch = id ? await ctx.db.get(id) : null;
    if (!id || !batch || batch.userId !== args.userId) {
      return { ok: false as const, error: "Batch not found." };
    }
    if (batch.status !== "QUEUED" && batch.status !== "SENDING") {
      return { ok: false as const, error: "This batch has already finished." };
    }
    const now = Date.now();
    const waiting = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", id).eq("status", "PENDING"))
      .take(MAX_RECIPIENTS_PER_BATCH);
    let cancelled = 0;
    for (const m of waiting) {
      if (m.attemptedAt) continue;
      await ctx.db.patch(m._id, {
        status: "FAILED",
        failureReason: notSentText(batch.route === "BUILTIN", "cancelled by you"),
        updatedAt: now,
      });
      cancelled++;
    }
    await ctx.db.patch(id, {
      failed: batch.failed + cancelled,
      notSent: (batch.notSent ?? 0) + cancelled,
    });
    return { ok: true as const, cancelled };
  },
});

// The user deletes a finished batch from History. The card disappears at once; its per-number rows
// are removed in small chunks afterwards. Wallet money records are never touched.
export const deleteBatch = internalMutation({
  args: { userId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("smsBatches", args.batchId);
    const batch = id ? await ctx.db.get(id) : null;
    if (!id || !batch || batch.userId !== args.userId) {
      return { ok: false as const, error: "Batch not found." };
    }
    if (batch.status === "QUEUED" || batch.status === "SENDING") {
      return { ok: false as const, error: "This batch is still sending. Stop it or wait until it finishes." };
    }
    await ctx.db.delete(id);
    await ctx.scheduler.runAfter(0, internal.features.smsBatches.deleteBatchMessages, { batchId: id });
    return { ok: true as const };
  },
});

export const deleteBatchMessages = internalMutation({
  args: { batchId: v.id("smsBatches") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId", (q) => q.eq("batchId", args.batchId))
      .take(CLEANUP_CHUNK);
    for (const m of rows) {
      await ctx.db.delete(m._id);
    }
    if (rows.length === CLEANUP_CHUNK) {
      await ctx.scheduler.runAfter(1000, internal.features.smsBatches.deleteBatchMessages, { batchId: args.batchId });
    }
  },
});

// Numbers the SMS company accepted that we have not yet heard a result for, and are due a look.
export const listDueDeliveryChecks = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_status_and_nextCheckAt", (q) => q.eq("status", "SENT").lte("nextCheckAt", now))
      .take(args.limit);
    return rows
      .filter((m) => m.providerMessageId)
      .map((m) => ({ id: m._id, providerMessageId: m.providerMessageId as string, system: m.system === true }));
  },
});

// Results of asking the SMS company. DELIVERED / FAILED are final; PENDING means "ask again later".
export const recordDeliveryResults = internalMutation({
  args: {
    results: v.array(
      v.object({
        id: v.id("smsBatchMessages"),
        outcome: v.union(v.literal("DELIVERED"), v.literal("FAILED"), v.literal("PENDING")),
        reason: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const perBatch = new Map<Id<"smsBatches">, { delivered: number; failed: number }>();
    for (const r of args.results) {
      const m = await ctx.db.get(r.id);
      if (!m || m.status !== "SENT") continue; // already settled, or deleted
      if (r.outcome === "PENDING") {
        const age = now - m.createdAt;
        await ctx.db.patch(r.id, {
          nextCheckAt: age >= STOP_CHECKING_AFTER_MS ? NEVER : now + nextCheckDelay(age),
        });
        continue;
      }
      const tally = perBatch.get(m.batchId) ?? { delivered: 0, failed: 0 };
      if (r.outcome === "DELIVERED") {
        await ctx.db.patch(r.id, { status: "DELIVERED", nextCheckAt: NEVER, updatedAt: now });
        tally.delivered++;
      } else {
        await ctx.db.patch(r.id, {
          status: "FAILED",
          failureReason: r.reason ?? "Not delivered",
          nextCheckAt: NEVER,
          updatedAt: now,
        });
        tally.failed++;
      }
      perBatch.set(m.batchId, tally);
    }
    for (const [batchId, tally] of perBatch) {
      const b = await ctx.db.get(batchId);
      if (b) {
        await ctx.db.patch(batchId, {
          delivered: b.delivered + tally.delivered,
          failed: b.failed + tally.failed,
        });
      }
    }
  },
});

// Daily cleanup: per-number rows are kept 90 days, then deleted (the batch rows stay forever).
// Deletes a chunk at a time and schedules itself again until nothing older is left.
const MESSAGE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const CLEANUP_CHUNK = 500;
export const deleteOldBatchMessages = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - MESSAGE_RETENTION_MS;
    const old = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
      .take(CLEANUP_CHUNK);
    for (const m of old) {
      await ctx.db.delete(m._id);
    }
    // Campaign sender-ID replies leave no History card, so their batch rows go after 90 days too.
    const oldCampaign = await ctx.db
      .query("smsBatches")
      .withIndex("by_source_and_createdAt", (q) => q.eq("source", "CAMPAIGN").lt("createdAt", cutoff))
      .take(CLEANUP_CHUNK);
    for (const b of oldCampaign) {
      if (b.status === "COMPLETED" || b.status === "NOT_SENT_REFUNDED") await ctx.db.delete(b._id);
    }
    if (old.length === CLEANUP_CHUNK || oldCampaign.length === CLEANUP_CHUNK) {
      await ctx.scheduler.runAfter(1000, internal.features.smsBatches.deleteOldBatchMessages, {});
    }
    return { deleted: old.length };
  },
});

// Batches nobody is working on (a sender died, or the first run never started).
export const listResumable = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const queued = await ctx.db.query("smsBatches").withIndex("by_status", (q) => q.eq("status", "QUEUED")).take(20);
    const sending = await ctx.db.query("smsBatches").withIndex("by_status", (q) => q.eq("status", "SENDING")).take(20);
    return [
      ...queued.filter((b) => b.createdAt < now - 60 * 1000 && (!b.leaseUntil || b.leaseUntil < now)),
      ...sending.filter((b) => !b.leaseUntil || b.leaseUntil < now),
    ].map((b) => b._id);
  },
});

export const batchSummary = (b: {
  _id: any;
  createdAt: number;
  route: string;
  status: string;
  message: string;
  recipients: number;
  parts: number;
  cost?: number;
  refunded?: number;
  delivered: number;
  failed: number;
}) => ({
  id: b._id as string,
  createdAt: b.createdAt,
  route: b.route,
  status: b.status,
  message: b.message,
  recipients: b.recipients,
  parts: b.parts,
  cost: b.cost ?? null, // null on the own-keys routes (the provider bills the user)
  refunded: b.refunded ?? 0,
  delivered: b.delivered,
  failed: b.failed,
});

// History list: the user's most recent batches, newest first.
export const listBatches = internalQuery({
  args: { userId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 50), 1), 100);
    const rows = await ctx.db
      .query("smsBatches")
      .withIndex("by_userId_and_source_and_createdAt", (q) => q.eq("userId", args.userId).eq("source", undefined))
      .order("desc")
      .take(limit);
    return rows.map(batchSummary);
  },
});

// One batch with its failure reasons grouped and counted (what the detail screen shows).
export const getBatchDetail = internalQuery({
  args: { userId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("smsBatches", args.batchId);
    if (!id) return null;
    const b = await ctx.db.get(id);
    if (!b || b.userId !== args.userId) return null;

    const failedRows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", id).eq("status", "FAILED"))
      .take(MAX_RECIPIENTS_PER_BATCH);
    const counts = new Map<string, number>();
    for (const m of failedRows) {
      const reason = (m.failureReason ?? "Not delivered").replace(REJECTED_PREFIX, "");
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
    const failureReasons = [...counts.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, c) => c.count - a.count);

    return { ...batchSummary(b), failureReasons };
  },
});

// What the app polls while a batch is going out.
export const getBatchStatus = internalQuery({
  args: { userId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("smsBatches", args.batchId);
    if (!id) return null;
    const b = await ctx.db.get(id);
    if (!b || b.userId !== args.userId) return null;
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    return {
      status: b.status,
      recipients: b.recipients,
      parts: b.parts,
      cost: b.cost ?? 0,
      delivered: b.delivered,
      failed: b.failed,
      refunded: b.refunded ?? 0,
      balance: wallet?.balance ?? 0,
    };
  },
});
