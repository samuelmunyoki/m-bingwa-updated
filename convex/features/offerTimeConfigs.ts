import { v } from "convex/values";
import { mutation } from "../functions";
import { query, MutationCtx } from "../_generated/server";
import { BackendResponse } from "../../lib/custom_types";

// Backend persistence + cross-device sync only for Offer Time Configs (pairs two offers sharing
// a price with daily time windows, so the Android app can auto-switch which is "active" as
// Safaricom rotates offers by time of day). The website's Offers page now has a Time Configs
// screen that reads/writes this table too (app/_components/time_configs/TimeConfigsMain.tsx).
// See project_offer_time_config_feature memory (Android repo) / plan
// "enumerated-splashing-wadler". Mirrors features/bundles.ts's create/update/delete-by-string-id
// conventions, including the local-UUID-then-reconcile-to-Convex-id pattern
// (PatternOfferDao.updateOfferId's Android-side counterpart).

const variantAKindArgs = v.union(v.literal("NORMAL"), v.literal("PATTERN"));
// Variant B only — "NONE" means a single-offer schedule with no partner to switch to.
const variantBKindArgs = v.union(v.literal("NORMAL"), v.literal("PATTERN"), v.literal("NONE"));

const variantFields = {
  price: v.number(),
  isEnabled: v.boolean(),
  variantAKind: variantAKindArgs,
  variantAStartTime: v.string(),
  variantAEndTime: v.string(),
  variantABundleId: v.optional(v.string()),
  variantAServerOfferId: v.optional(v.string()),
  variantAPatternSnapshotJson: v.optional(v.string()),
  variantBKind: variantBKindArgs,
  variantBStartTime: v.string(),
  variantBEndTime: v.string(),
  variantBBundleId: v.optional(v.string()),
  variantBServerOfferId: v.optional(v.string()),
  variantBPatternSnapshotJson: v.optional(v.string()),
};

// Server-side guardrails, same rules the phone already enforces locally in saveTimeConfig — so a
// config saved from the website, or from the phone while the website saved at the same moment,
// can't end up as two configs for one price or one offer in two configs. Returns an error
// message, or null when the config is fine. An offer id that isn't a real bundle id yet (the
// phone can send a local placeholder id for an offer whose own upload hasn't reached the server)
// is allowed through; only an offer that exists and belongs to someone else is rejected.
async function findConfigProblem(
  ctx: { db: MutationCtx["db"] },
  args: {
    userId: string;
    price: number;
    variantABundleId?: string;
    variantBBundleId?: string;
  },
  selfId?: string
): Promise<string | null> {
  const others = (
    await ctx.db
      .query("offerTimeConfigs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect()
  ).filter((c) => c._id.toString() !== selfId);

  const claimed = new Set(
    others
      .flatMap((c) => [c.variantABundleId, c.variantBBundleId])
      .filter((x): x is string => !!x)
  );
  const mine = [args.variantABundleId, args.variantBBundleId].filter((x): x is string => !!x);

  if (
    others.some((c) => Math.trunc(c.price) === Math.trunc(args.price)) ||
    mine.some((id) => claimed.has(id))
  ) {
    return "This price/offer is already part of another Time Config";
  }
  if (mine.length === 2 && mine[0] === mine[1]) {
    return "Variant A and B can't be the same offer";
  }
  for (const id of mine) {
    const bundleId = ctx.db.normalizeId("bundles", id);
    if (!bundleId) continue;
    const bundle = await ctx.db.get(bundleId);
    if (bundle && bundle.userId !== args.userId) {
      return "Offer not found or you don't have permission to use it.";
    }
  }
  return null;
}

export const getOfferTimeConfigs = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("offerTimeConfigs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
  },
});

export const createOfferTimeConfigFromAPI = mutation({
  args: { userId: v.string(), ...variantFields },
  handler: async (ctx, args) => {
    const problem = await findConfigProblem(ctx, args);
    if (problem) {
      return { status: "error", message: problem, data: null } as BackendResponse;
    }
    try {
      const id = await ctx.db.insert("offerTimeConfigs", args);
      return {
        status: "success",
        message: "Time Config created",
        data: { id: id.toString() },
      } as BackendResponse;
    } catch (error: any) {
      return {
        status: "error",
        message: error.message ?? "Failed to create Time Config",
        data: null,
      } as BackendResponse;
    }
  },
});

export const updateOfferTimeConfigFromAPI = mutation({
  args: { id: v.string(), userId: v.string(), ...variantFields },
  handler: async (ctx, args) => {
    const { id, userId, ...updates } = args;
    const existing = await ctx.db
      .query("offerTimeConfigs")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();

    if (!existing || existing.userId !== userId) {
      return {
        status: "error",
        message: "Time Config not found or you don't have permission to update it.",
        data: null,
      } as BackendResponse;
    }

    const problem = await findConfigProblem(ctx, { ...updates, userId }, existing._id.toString());
    if (problem) {
      return { status: "error", message: problem, data: null } as BackendResponse;
    }

    try {
      await ctx.db.patch(existing._id, updates);
      return { status: "success", message: "Time Config updated", data: null } as BackendResponse;
    } catch (error: any) {
      return {
        status: "error",
        message: error.message ?? "Failed to update Time Config",
        data: null,
      } as BackendResponse;
    }
  },
});

export const deleteOfferTimeConfigFromAPI = mutation({
  args: { id: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const existing = await ctx.db
      .query("offerTimeConfigs")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();

    if (!existing) {
      throw new Error("Time Config not found");
    }
    if (existing.userId !== userId) {
      throw new Error("Permission denied");
    }
    await ctx.db.delete(existing._id);
  },
});
