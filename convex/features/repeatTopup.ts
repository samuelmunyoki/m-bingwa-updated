import { v } from "convex/values";
import { mutation } from "../functions";
import { query } from "../_generated/server";
import { BackendResponse } from "../../lib/custom_types";

// Backend persistence + cross-device sync only for Repeat Purchase Top-up (pairs an offer a customer
// already bought today with the bigger offer they get by adding money). No website UI reads or
// writes these tables. Held payments are NOT stored here: they live on the phone only.
// Same id conventions as features/offerFallbackConfigs.ts.

const pairFields = {
  mainBundleId: v.string(),
  mainOfferName: v.string(),
  mainPrice: v.number(),
  pairedBundleId: v.string(),
  pairedOfferName: v.string(),
  pairedPrice: v.number(),
};

export const getRepeatTopup = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const pairs = await ctx.db
      .query("repeatTopupPairs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    const settings = await ctx.db
      .query("repeatTopupSettings")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    return { pairs, isEnabled: settings ? settings.isEnabled : null };
  },
});

export const createRepeatTopupPairFromAPI = mutation({
  args: { userId: v.string(), ...pairFields },
  handler: async (ctx, args) => {
    try {
      const id = await ctx.db.insert("repeatTopupPairs", args);
      return {
        status: "success",
        message: "Repeat Top-up pair created",
        data: { id: id.toString() },
      } as BackendResponse;
    } catch (error: any) {
      return {
        status: "error",
        message: error.message ?? "Failed to create Repeat Top-up pair",
        data: null,
      } as BackendResponse;
    }
  },
});

export const updateRepeatTopupPairFromAPI = mutation({
  args: { id: v.string(), userId: v.string(), ...pairFields },
  handler: async (ctx, args) => {
    const { id, userId, ...updates } = args;
    const existing = await ctx.db
      .query("repeatTopupPairs")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();

    if (!existing || existing.userId !== userId) {
      return {
        status: "error",
        message: "Repeat Top-up pair not found or you don't have permission to update it.",
        data: null,
      } as BackendResponse;
    }

    try {
      await ctx.db.patch(existing._id, updates);
      return { status: "success", message: "Repeat Top-up pair updated", data: null } as BackendResponse;
    } catch (error: any) {
      return {
        status: "error",
        message: error.message ?? "Failed to update Repeat Top-up pair",
        data: null,
      } as BackendResponse;
    }
  },
});

export const deleteRepeatTopupPairFromAPI = mutation({
  args: { id: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const existing = await ctx.db
      .query("repeatTopupPairs")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();

    if (!existing) {
      throw new Error("Repeat Top-up pair not found");
    }
    if (existing.userId !== userId) {
      throw new Error("Permission denied");
    }
    await ctx.db.delete(existing._id);
  },
});

export const setRepeatTopupEnabledFromAPI = mutation({
  args: { userId: v.string(), isEnabled: v.boolean() },
  handler: async (ctx, args) => {
    try {
      const existing = await ctx.db
        .query("repeatTopupSettings")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, { isEnabled: args.isEnabled });
      } else {
        await ctx.db.insert("repeatTopupSettings", args);
      }
      return { status: "success", message: "Repeat Top-up switch saved", data: null } as BackendResponse;
    } catch (error: any) {
      return {
        status: "error",
        message: error.message ?? "Failed to save Repeat Top-up switch",
        data: null,
      } as BackendResponse;
    }
  },
});
