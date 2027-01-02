import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireAdmin } from "../adminAuth";
import { insertPromoBatch, MAX_PARTS, partsFor, REJECTED_PREFIX } from "./smsBatches";

// Promo SMS: an admin sends one message to every user with no access (no active days and no tokens),
// under the M-Bingwa sender ID. Sending, results and Stop reuse the Bulk SMS machinery.
const MAX_PROMO_RECIPIENTS = 2000;
const HISTORY_LIMIT = 20;
const STOP_LINK = "m-bingwa.com/s/";
const TOKEN_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

const newToken = () =>
  Array.from({ length: 8 }, () => TOKEN_CHARS[Math.floor(Math.random() * TOKEN_CHARS.length)]).join("");

const withStopLine = (message: string, token: string) => `${message}\nStop: ${STOP_LINK}${token}`;

// 07.. / 01.. / +254.. / 254.. / 7.. -> 2547XXXXXXXX, or null when it is not a Kenyan mobile number.
const cleanPhone = (raw: string): string | null => {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "254" + digits.slice(1);
  else if (digits.length === 9) digits = "254" + digits;
  return /^254[17]\d{8}$/.test(digits) ? digits : null;
};

const hasAccess = (u: Doc<"users">, nowSeconds: number) =>
  (u.isSubscribed === true && (u.subscriptionEnds ?? 0) > nowSeconds) || (u.tokenBalance ?? 0) > 0;

// Who gets a promo, and why the others are left out. Always worked out here, never sent by the browser.
const pickRecipients = (users: Doc<"users">[], stopped: Set<string>) => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  // A number is left out if ANY account using it has access or is suspended.
  const accessPhones = new Set<string>();
  const suspendedPhones = new Set<string>();
  for (const u of users) {
    const phone = cleanPhone(u.phoneNumber ?? "");
    if (!phone) continue;
    if (hasAccess(u, nowSeconds) || u.isAdmin) accessPhones.add(phone);
    if (u.suspended) suspendedPhones.add(phone);
  }

  const skipped = { badNumber: 0, suspended: 0, hasAccess: 0, stopped: 0, repeated: 0 };
  const list: { userId: Id<"users">; phone: string }[] = [];
  const seen = new Set<string>();
  let noAccess = 0;
  for (const u of users) {
    if (hasAccess(u, nowSeconds) || u.isAdmin) continue;
    noAccess++;
    const phone = cleanPhone(u.phoneNumber ?? "");
    if (!phone) skipped.badNumber++;
    else if (suspendedPhones.has(phone)) skipped.suspended++;
    else if (accessPhones.has(phone)) skipped.hasAccess++;
    else if (stopped.has(phone)) skipped.stopped++;
    else if (seen.has(phone)) skipped.repeated++;
    else {
      seen.add(phone);
      list.push({ userId: u._id, phone });
    }
  }
  return { noAccess, list, skipped };
};

const stoppedRows = (ctx: QueryCtx) =>
  ctx.db
    .query("promoStops")
    .withIndex("by_stoppedAt", (q) => q.gt("stoppedAt", 0))
    .order("desc")
    .collect();

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const identity = await ctx.auth.getUserIdentity();
    const users = await ctx.db.query("users").collect();
    const stopped = await stoppedRows(ctx);
    const { noAccess, list, skipped } = pickRecipients(users, new Set(stopped.map((s) => s.phone)));

    const nowSeconds = Math.floor(Date.now() / 1000);
    const usersById = new Map(users.map((u) => [u._id, u]));
    const sends = await ctx.db.query("promoSends").withIndex("by_createdAt").order("desc").take(HISTORY_LIMIT);
    const history = [];
    for (const s of sends) {
      const batch = await ctx.db.get(s.batchId);
      history.push({
        id: s._id,
        createdAt: s.createdAt,
        message: s.message,
        isTest: s.isTest,
        isResend: !!s.retryOf,
        retriedAt: s.retriedAt ?? null,
        status: batch?.status ?? "COMPLETED",
        recipients: batch?.recipients ?? 0,
        delivered: batch?.delivered ?? 0,
        failed: batch?.failed ?? 0,
        // Of the people it was sent to, how many have days or tokens today.
        cameBack: s.isTest
          ? null
          : s.recipientUserIds.filter((id) => {
              const u = usersById.get(id);
              return !!u && hasAccess(u, nowSeconds);
            }).length,
      });
    }

    const settings = await ctx.db.query("promoSettings").first();

    return {
      savedMessage: settings?.savedMessage ?? null,
      noAccess,
      willReceive: list.length,
      recipients: list
        .map((r) => ({ name: usersById.get(r.userId)?.name ?? "", phone: r.phone }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      skipped,
      myPhone: users.find((u) => u.userId === identity?.subject)?.phoneNumber ?? "",
      stopped: stopped.map((s) => ({ phone: s.phone, stoppedAt: s.stoppedAt ?? 0 })),
      history,
    };
  },
});

export const saveMessage = mutation({
  args: { message: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    await requireAdmin(ctx);
    const message = args.message.trim();
    if (!message) return { ok: false, error: "Type a message first." };
    if (partsFor(withStopLine(message, "XXXXXXXX")) > MAX_PARTS) {
      return { ok: false, error: `Message is too long. The most is ${MAX_PARTS} SMS parts.` };
    }
    const row = await ctx.db.query("promoSettings").first();
    if (row) await ctx.db.patch(row._id, { savedMessage: message, updatedAt: Date.now() });
    else await ctx.db.insert("promoSettings", { savedMessage: message, updatedAt: Date.now() });
    return { ok: true };
  },
});

// The numbers behind one History count. Per-number rows are deleted after 90 days.
export const getSendNumbers = query({
  args: {
    sendId: v.id("promoSends"),
    which: v.union(v.literal("delivered"), v.literal("failed"), v.literal("waiting")),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const send = await ctx.db.get(args.sendId);
    if (!send) return [];

    const names = new Map<string, string>();
    for (const id of send.recipientUserIds) {
      const u = await ctx.db.get(id);
      const phone = cleanPhone(u?.phoneNumber ?? "");
      if (phone) names.set(phone, u?.name ?? "");
    }

    const statuses =
      args.which === "delivered"
        ? (["DELIVERED"] as const)
        : args.which === "failed"
          ? (["FAILED"] as const)
          : (["SENT", "PENDING"] as const);
    const out: { name: string; phone: string; note: string }[] = [];
    for (const status of statuses) {
      const rows = await ctx.db
        .query("smsBatchMessages")
        .withIndex("by_batchId_and_status", (q) => q.eq("batchId", send.batchId).eq("status", status))
        .collect();
      for (const m of rows) {
        out.push({
          name: names.get(m.phone) ?? "",
          phone: m.phone,
          note:
            status === "FAILED"
              ? (m.failureReason ?? "Not delivered").replace(REJECTED_PREFIX, "")
              : status === "PENDING"
                ? "Not sent yet"
                : "",
        });
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  },
});

type SendResult = { ok: true; recipients: number } | { ok: false; error: string };

// Shared by the real send and the test send.
const startSend = async (
  ctx: MutationCtx,
  args: { message: string; requestId: string },
  recipients: { userId: Id<"users"> | null; phone: string }[],
  isTest: boolean
): Promise<SendResult> => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return { ok: false, error: "Not signed in." };

  // The same tap sent twice never sends twice.
  const existing = await ctx.db
    .query("promoSends")
    .withIndex("by_requestId", (q) => q.eq("requestId", args.requestId))
    .first();
  if (existing) return { ok: true, recipients: recipients.length };

  const message = args.message.trim();
  if (!message) return { ok: false, error: "Type a message first." };
  const parts = partsFor(withStopLine(message, "XXXXXXXX"));
  if (parts > MAX_PARTS) return { ok: false, error: `Message is too long. The most is ${MAX_PARTS} SMS parts.` };
  if (recipients.length === 0) return { ok: false, error: "There is nobody to send to." };
  if (recipients.length > MAX_PROMO_RECIPIENTS) {
    return { ok: false, error: `A promo can go to at most ${MAX_PROMO_RECIPIENTS} numbers at once.` };
  }

  // Each number keeps one stop link for good.
  const tokens = new Map((await ctx.db.query("promoStops").collect()).map((s) => [s.phone, s.token]));
  const messages = [];
  for (const r of recipients) {
    let token = tokens.get(r.phone);
    if (!token) {
      token = newToken();
      await ctx.db.insert("promoStops", { phone: r.phone, token, createdAt: Date.now() });
    }
    messages.push({ phone: r.phone, text: withStopLine(message, token) });
  }

  const batchId = await insertPromoBatch(ctx, {
    userId: identity.subject,
    requestId: args.requestId,
    message,
    parts,
    messages,
  });
  await ctx.db.insert("promoSends", {
    requestId: args.requestId,
    batchId,
    message,
    sentBy: identity.subject,
    isTest,
    recipientUserIds: recipients.flatMap((r) => (r.userId ? [r.userId] : [])),
    createdAt: Date.now(),
  });
  return { ok: true, recipients: recipients.length };
};

export const sendTest = mutation({
  args: { message: v.string(), requestId: v.string(), phone: v.string() },
  handler: async (ctx, args): Promise<SendResult> => {
    await requireAdmin(ctx);
    const phone = cleanPhone(args.phone);
    if (!phone) return { ok: false, error: "That is not a valid Kenyan number." };
    return await startSend(ctx, args, [{ userId: null, phone }], true);
  },
});

const STILL_SENDING = "A promo is still sending. Wait for it to finish or stop it.";

const stillSending = async (ctx: MutationCtx, requestId: string) => {
  const recent = await ctx.db.query("promoSends").withIndex("by_createdAt").order("desc").take(HISTORY_LIMIT);
  for (const s of recent) {
    if (s.isTest || s.requestId === requestId) continue;
    const batch = await ctx.db.get(s.batchId);
    if (batch && (batch.status === "QUEUED" || batch.status === "SENDING")) return true;
  }
  return false;
};

// The failed numbers of one send that should still get it: still no access, not suspended or stopped.
const failedRecipients = async (ctx: QueryCtx, send: Doc<"promoSends">) => {
  const rows = await ctx.db
    .query("smsBatchMessages")
    .withIndex("by_batchId_and_status", (q) => q.eq("batchId", send.batchId).eq("status", "FAILED"))
    .collect();
  const failed = new Set(rows.map((m) => m.phone));
  const users = await ctx.db.query("users").collect();
  const stopped = new Set((await stoppedRows(ctx)).map((s) => s.phone));
  return pickRecipients(users, stopped).list.filter((r) => failed.has(r.phone));
};

// How many "Send again to failed" would reach now.
export const getResendCount = query({
  args: { sendId: v.id("promoSends") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const send = await ctx.db.get(args.sendId);
    return send ? (await failedRecipients(ctx, send)).length : 0;
  },
});

export const resendFailed = mutation({
  args: { sendId: v.id("promoSends"), requestId: v.string() },
  handler: async (ctx, args): Promise<SendResult> => {
    await requireAdmin(ctx);
    const send = await ctx.db.get(args.sendId);
    if (!send || send.isTest) return { ok: false, error: "Not found." };

    // The same tap sent twice.
    const existing = await ctx.db
      .query("promoSends")
      .withIndex("by_requestId", (q) => q.eq("requestId", args.requestId))
      .first();
    if (existing) return { ok: true, recipients: existing.recipientUserIds.length };

    // One resend per card: anything that fails again is resent from the newer card.
    if (send.retriedAt) return { ok: false, error: "Its failed numbers were already sent again." };
    const batch = await ctx.db.get(send.batchId);
    if (batch && (batch.status === "QUEUED" || batch.status === "SENDING")) return { ok: false, error: STILL_SENDING };
    if (await stillSending(ctx, args.requestId)) return { ok: false, error: STILL_SENDING };

    const result = await startSend(
      ctx,
      { message: send.message, requestId: args.requestId },
      await failedRecipients(ctx, send),
      false
    );
    if (result.ok) {
      const created = await ctx.db
        .query("promoSends")
        .withIndex("by_requestId", (q) => q.eq("requestId", args.requestId))
        .first();
      if (created) await ctx.db.patch(created._id, { retryOf: send._id });
      await ctx.db.patch(send._id, { retriedAt: Date.now() });
    }
    return result;
  },
});

export const sendToNoAccess = mutation({
  args: { message: v.string(), requestId: v.string() },
  handler: async (ctx, args): Promise<SendResult> => {
    await requireAdmin(ctx);
    if (await stillSending(ctx, args.requestId)) return { ok: false, error: STILL_SENDING };
    const users = await ctx.db.query("users").collect();
    const stopped = new Set((await stoppedRows(ctx)).map((s) => s.phone));
    return await startSend(ctx, args, pickRecipients(users, stopped).list, false);
  },
});

export const stopSend = mutation({
  args: { sendId: v.id("promoSends") },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    await requireAdmin(ctx);
    const send = await ctx.db.get(args.sendId);
    const batch = send ? await ctx.db.get(send.batchId) : null;
    if (!batch) return { ok: false, error: "Not found." };
    return await ctx.runMutation(internal.features.smsBatches.cancelBatch, {
      userId: batch.userId,
      batchId: batch._id,
    });
  },
});

// Admin adds or removes a number on the "don't send" list.
export const setStopped = mutation({
  args: { phone: v.string(), stopped: v.boolean() },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    await requireAdmin(ctx);
    const phone = cleanPhone(args.phone);
    if (!phone) return { ok: false, error: "That is not a valid Kenyan number." };
    const row = await ctx.db
      .query("promoStops")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .first();
    const stoppedAt = args.stopped ? Date.now() : undefined;
    if (row) await ctx.db.patch(row._id, { stoppedAt });
    else if (args.stopped) {
      await ctx.db.insert("promoStops", { phone, token: newToken(), stoppedAt, createdAt: Date.now() });
    }
    return { ok: true };
  },
});

// ─── Public stop page (no login) ─────────────────────────────────────────────
// The link in the SMS carries a random code. All it can do is stop promos to that one number,
// and the number itself is never returned.
const byToken = (ctx: QueryCtx, token: string) =>
  ctx.db
    .query("promoStops")
    .withIndex("by_token", (q) => q.eq("token", token))
    .first();

export const getStopStatus = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const row = await byToken(ctx, args.token);
    return { found: !!row, stopped: !!row?.stoppedAt };
  },
});

export const stopByToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean }> => {
    const row = await byToken(ctx, args.token);
    if (!row) return { ok: false };
    if (!row.stoppedAt) await ctx.db.patch(row._id, { stoppedAt: Date.now() });
    return { ok: true };
  },
});
