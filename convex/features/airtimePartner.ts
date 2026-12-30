import { mutation, query, MutationCtx } from "../_generated/server";
import { v } from "convex/values";

async function assertAdmin(ctx: MutationCtx, requestingUserId: string) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_user_id", (q) => q.eq("userId", requestingUserId))
    .first();
  if (!user?.isAdmin) throw new Error("Unauthorized");
}

export const get = query({
  args: {},
  handler: async (ctx) => {
    const partner = await ctx.db.query("airtimePartner").first();
    if (!partner) return null;
    const bannerUrl = partner.bannerStorageId
      ? await ctx.storage.getUrl(partner.bannerStorageId)
      : null;
    return { ...partner, bannerUrl };
  },
});

// Listened to live by the app. A JSON string in the same shape as /api/airtime-partner.
export const getPublic = query({
  args: {},
  handler: async (ctx) => {
    const partner = await ctx.db.query("airtimePartner").first();
    if (!partner?.enabled) return JSON.stringify({ enabled: false });

    const { name, headline, description, phone, buttonText, link, updatedAt } = partner;
    const bannerUrl = partner.bannerStorageId
      ? await ctx.storage.getUrl(partner.bannerStorageId)
      : null;
    return JSON.stringify({
      enabled: true, name, headline, description, phone, buttonText, link, bannerUrl, updatedAt,
    });
  },
});

export const generateUploadUrl = mutation({
  args: { requestingUserId: v.string() },
  handler: async (ctx, args) => {
    await assertAdmin(ctx, args.requestingUserId);
    return await ctx.storage.generateUploadUrl();
  },
});

export const save = mutation({
  args: {
    requestingUserId: v.string(),
    name: v.string(),
    headline: v.string(),
    description: v.string(),
    phone: v.string(),
    buttonText: v.string(),
    link: v.string(),
    bannerStorageId: v.optional(v.id("_storage")),
    removeBanner: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await assertAdmin(ctx, args.requestingUserId);

    const details = {
      name: args.name.trim(),
      headline: args.headline.trim(),
      description: args.description.trim(),
      phone: args.phone.trim(),
      buttonText: args.buttonText.trim(),
      link: args.link.trim(),
    };
    if (details.link && !/^https?:\/\/\S+$/i.test(details.link)) {
      throw new Error("The link must start with http:// or https://");
    }

    const existing = await ctx.db.query("airtimePartner").first();
    if (existing?.enabled && (!details.name || !details.link)) {
      throw new Error("Switch the partner off before clearing the name or link");
    }

    const oldBanner = existing?.bannerStorageId;
    const bannerStorageId = args.removeBanner ? undefined : args.bannerStorageId ?? oldBanner;
    const record = { ...details, bannerStorageId, updatedAt: Date.now() };

    if (existing) {
      await ctx.db.patch(existing._id, record);
    } else {
      await ctx.db.insert("airtimePartner", { ...record, enabled: false });
    }
    if (oldBanner && oldBanner !== bannerStorageId) await ctx.storage.delete(oldBanner);
  },
});

export const setEnabled = mutation({
  args: { requestingUserId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    await assertAdmin(ctx, args.requestingUserId);
    const existing = await ctx.db.query("airtimePartner").first();
    if (!existing || (args.enabled && (!existing.name || !existing.link))) {
      throw new Error("Save the partner name and link first");
    }
    await ctx.db.patch(existing._id, { enabled: args.enabled, updatedAt: Date.now() });
  },
});
