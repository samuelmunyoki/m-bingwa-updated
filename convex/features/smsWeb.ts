import { v } from "convex/values";
import type { Auth } from "convex/server";
import { query, mutation, internalQuery } from "../_generated/server";
import type { DatabaseReader } from "../_generated/server";
import { internal } from "../_generated/api";
import { spentSoFar } from "./smsWallet";
import { PRICE_PER_PART } from "./smsPricing";
import { batchSummary, REJECTED_PREFIX } from "./smsBatches";

// Bulk SMS for the WEBSITE. Same data as the app (wallet, History, batches are keyed by the phone
// profile's id), but every call first proves the signed-in website user owns that profile.
// The app's own calls (HTTP routes, identified by userId only) are not touched by this file.

type Ctx = { db: DatabaseReader; auth: Auth };

// Is this signed-in user (subject) the profile's owner or one of its additional owners?
async function ownsProfile(db: DatabaseReader, profileId: string, subject: string): Promise<boolean> {
  const profile = await db
    .query("phoneProfiles")
    .withIndex("by_profileId", (q) => q.eq("profileId", profileId))
    .first();
  if (!profile) return false;
  return profile.ownerId === subject || !!profile.additionalOwnerIds?.includes(subject);
}

// The signed-in user must be the profile's owner or one of its additional owners.
async function requireProfileOwner(ctx: Ctx, profileId: string): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in.");
  if (!(await ownsProfile(ctx.db, profileId, identity.subject))) {
    throw new Error("You do not have access to this phone profile.");
  }
}

// Used by the website's connect-provider action (actions cannot read the database directly).
export const isProfileOwner = internalQuery({
  args: { profileId: v.string(), subject: v.string() },
  handler: async (ctx, args): Promise<boolean> => ownsProfile(ctx.db, args.profileId, args.subject),
});

const providerValidator = v.union(v.literal("BYTEWAVE"), v.literal("TEXTSMS"));

// { balance, spent, pricePerPart } for the selected phone profile.
export const getWallet = query({
  args: { profileId: v.string() },
  handler: async (ctx, args) => {
    await requireProfileOwner(ctx, args.profileId);
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.profileId))
      .first();
    return {
      balance: wallet?.balance ?? 0,
      spent: await spentSoFar(ctx, wallet, args.profileId),
      pricePerPart: PRICE_PER_PART,
    };
  },
});

// History list: newest first. Campaign sender-ID replies are not part of it.
export const listBatches = query({
  args: { profileId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireProfileOwner(ctx, args.profileId);
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 50), 1), 100);
    const rows = await ctx.db
      .query("smsBatches")
      .withIndex("by_userId_and_source_and_createdAt", (q) => q.eq("userId", args.profileId).eq("source", undefined))
      .order("desc")
      .take(limit);
    return rows.map(batchSummary);
  },
});

// One batch with its failure reasons grouped and counted.
export const getBatchDetail = query({
  args: { profileId: v.string(), batchId: v.string() },
  handler: async (ctx, args) => {
    await requireProfileOwner(ctx, args.profileId);
    const id = ctx.db.normalizeId("smsBatches", args.batchId);
    if (!id) return null;
    const b = await ctx.db.get(id);
    if (!b || b.userId !== args.profileId) return null;

    const failedRows = await ctx.db
      .query("smsBatchMessages")
      .withIndex("by_batchId_and_status", (q) => q.eq("batchId", id).eq("status", "FAILED"))
      .take(5000);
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

// Delete a finished batch from History (wallet money records are never touched).
export const deleteBatch = mutation({
  args: { profileId: v.string(), batchId: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    await requireProfileOwner(ctx, args.profileId);
    return await ctx.runMutation(internal.features.smsBatches.deleteBatch, {
      userId: args.profileId,
      batchId: args.batchId,
    });
  },
});

// ─── Providers (own keys) ────────────────────────────────────────────────────
// What the website may see: never the keys, only the masked end and the sender name.
export const listProviders = query({
  args: { profileId: v.string() },
  handler: async (ctx, args) => {
    await requireProfileOwner(ctx, args.profileId);
    const rows = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId", (q) => q.eq("userId", args.profileId))
      .take(10);
    return rows.map((p) => ({
      provider: p.provider,
      maskedKey: p.maskedKey,
      senderId: p.senderId,
      isActive: p.isActive,
    }));
  },
});

// "Use this for sending": only one provider is in use at a time.
export const useProvider = mutation({
  args: { profileId: v.string(), provider: providerValidator },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string }> => {
    await requireProfileOwner(ctx, args.profileId);
    return await ctx.runMutation(internal.features.smsProviders.setActiveProvider, {
      userId: args.profileId,
      provider: args.provider,
    });
  },
});

export const disconnectProvider = mutation({
  args: { profileId: v.string(), provider: providerValidator },
  handler: async (ctx, args): Promise<{ ok: boolean }> => {
    await requireProfileOwner(ctx, args.profileId);
    return await ctx.runMutation(internal.features.smsProviders.deleteProvider, {
      userId: args.profileId,
      provider: args.provider,
    });
  },
});

// ─── Sending ─────────────────────────────────────────────────────────────────
type SendResult =
  | { ok: true; duplicate: boolean; batchId: string; recipients: number; parts: number; cost: number; balance: number }
  | { ok: false; error: string };

// Charge (built-in route) and start sending. Exactly the app's rules: the same requestId can never
// send or charge twice, the server refuses a send the wallet cannot cover.
export const sendBatch = mutation({
  args: {
    profileId: v.string(),
    requestId: v.string(),
    message: v.string(),
    phones: v.array(v.string()),
    provider: v.optional(providerValidator),
  },
  handler: async (ctx, args): Promise<SendResult> => {
    await requireProfileOwner(ctx, args.profileId);
    return await ctx.runMutation(internal.features.smsBatches.createBatch, {
      userId: args.profileId,
      requestId: args.requestId,
      message: args.message,
      phones: args.phones,
      provider: args.provider,
    });
  },
});

// Stop: numbers not yet handed to the SMS company are cancelled (and refunded on the built-in route).
export const stopBatch = mutation({
  args: { profileId: v.string(), batchId: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean; error?: string; cancelled?: number }> => {
    await requireProfileOwner(ctx, args.profileId);
    return await ctx.runMutation(internal.features.smsBatches.cancelBatch, {
      userId: args.profileId,
      batchId: args.batchId,
    });
  },
});

// ─── Wallet top-up (M-Pesa) ──────────────────────────────────────────────────
// The phone number saved on this profile, to pre-fill the M-Pesa number box.
export const getTopupInfo = query({
  args: { profileId: v.string() },
  handler: async (ctx, args): Promise<{ phoneNumber: string | null }> => {
    await requireProfileOwner(ctx, args.profileId);
    const profile = await ctx.db
      .query("phoneProfiles")
      .withIndex("by_profileId", (q) => q.eq("profileId", args.profileId))
      .first();
    return { phoneNumber: profile?.phoneNumber ?? null };
  },
});

// Live status of one top-up (the page keeps this open while you enter your PIN, so it changes the
// moment M-Pesa confirms). The wallet is only ever credited by the server, never from here.
export const getTopupStatus = query({
  args: { profileId: v.string(), topupId: v.string() },
  handler: async (ctx, args) => {
    await requireProfileOwner(ctx, args.profileId);
    const id = ctx.db.normalizeId("smsTopups", args.topupId);
    if (!id) return null;
    const topup = await ctx.db.get(id);
    if (!topup || topup.userId !== args.profileId) return null;
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.profileId))
      .first();
    return {
      status: topup.status,
      amount: topup.amount,
      resultDesc: topup.resultDesc ?? null,
      balance: wallet?.balance ?? 0,
    };
  },
});
