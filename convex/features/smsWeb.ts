import { v } from "convex/values";
import type { Auth } from "convex/server";
import { query, mutation } from "../_generated/server";
import type { DatabaseReader } from "../_generated/server";
import { internal } from "../_generated/api";
import { spentSoFar } from "./smsWallet";
import { PRICE_PER_PART } from "./smsPricing";
import { batchSummary, REJECTED_PREFIX } from "./smsBatches";

// Bulk SMS for the WEBSITE. Same data as the app (wallet, History, batches are keyed by the phone
// profile's id), but every call first proves the signed-in website user owns that profile.
// The app's own calls (HTTP routes, identified by userId only) are not touched by this file.

type Ctx = { db: DatabaseReader; auth: Auth };

// The signed-in user must be the profile's owner or one of its additional owners.
async function requireProfileOwner(ctx: Ctx, profileId: string): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in.");
  const profile = await ctx.db
    .query("phoneProfiles")
    .withIndex("by_profileId", (q) => q.eq("profileId", profileId))
    .first();
  if (!profile) throw new Error("This phone profile was not found.");
  const me = identity.subject;
  if (profile.ownerId !== me && !profile.additionalOwnerIds?.includes(me)) {
    throw new Error("You do not have access to this phone profile.");
  }
}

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
