import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

// Bulk SMS: a user's own SMS provider account (own-keys route). The keys are stored encrypted
// (see actions/smsProviders.ts); nothing here ever returns them to the app.
const providerValidator = v.union(v.literal("BYTEWAVE"), v.literal("TEXTSMS"));

// The user must exist before we store anything for them.
export const userExists = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId))
      .first();
    return !!user;
  },
});

// Save (or replace) the keys for one provider and make it the one used for sending.
export const saveProvider = internalMutation({
  args: {
    userId: v.string(),
    provider: providerValidator,
    encryptedCredentials: v.string(),
    maskedKey: v.string(),
    senderId: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const all = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .take(10);
    for (const p of all) {
      if (p.provider !== args.provider && p.isActive) {
        await ctx.db.patch(p._id, { isActive: false, updatedAt: now });
      }
    }
    const existing = all.find((p) => p.provider === args.provider);
    const fields = {
      encryptedCredentials: args.encryptedCredentials,
      maskedKey: args.maskedKey,
      senderId: args.senderId,
      testPassed: true,
      isActive: true,
      updatedAt: now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("smsProviders", { userId: args.userId, provider: args.provider, createdAt: now, ...fields });
    }
  },
});

// What the app may see: never the keys.
export const listProviders = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .take(10);
    return rows.map((p) => ({
      provider: p.provider,
      maskedKey: p.maskedKey,
      senderId: p.senderId,
      isActive: p.isActive,
    }));
  },
});

// "Use this for sending": only one provider is active at a time.
export const setActiveProvider = internalMutation({
  args: { userId: v.string(), provider: providerValidator },
  handler: async (ctx, args) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .take(10);
    if (!rows.some((p) => p.provider === args.provider)) {
      return { ok: false as const, error: "Connect this provider first." };
    }
    for (const p of rows) {
      const shouldBeActive = p.provider === args.provider;
      if (p.isActive !== shouldBeActive) {
        await ctx.db.patch(p._id, { isActive: shouldBeActive, updatedAt: now });
      }
    }
    return { ok: true as const };
  },
});

export const deleteProvider = internalMutation({
  args: { userId: v.string(), provider: providerValidator },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId_and_provider", (q) => q.eq("userId", args.userId).eq("provider", args.provider))
      .first();
    if (row) await ctx.db.delete(row._id);
    return { ok: true as const };
  },
});

// Only the background sender reads this (it decrypts the blob). Never exposed over HTTP.
export const getCredentials = internalQuery({
  args: { userId: v.string(), provider: providerValidator },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId_and_provider", (q) => q.eq("userId", args.userId).eq("provider", args.provider))
      .first();
    if (!row || !row.testPassed) return null;
    return { encryptedCredentials: row.encryptedCredentials, senderId: row.senderId };
  },
});
