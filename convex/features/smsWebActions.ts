"use node";
import { v } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";

// Website actions for Bulk SMS (separate file because actions that talk to the provider run in the
// Node runtime). Same sign-in check as smsWeb.ts, done here through an internal query.
type ConnectResult = { success: boolean; error?: string; maskedKey?: string; senderId?: string };

// Test the user's own keys with the provider and, only if they work, save them encrypted and make
// them the provider in use. The keys are never returned.
export const connectProvider = action({
  args: {
    profileId: v.string(),
    provider: v.union(v.literal("TEXTSMS"), v.literal("BYTEWAVE")),
    apiKey: v.string(),
    partnerId: v.optional(v.string()),
    senderId: v.string(),
  },
  handler: async (ctx, args): Promise<ConnectResult> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { success: false, error: "Not signed in." };
    const owns: boolean = await ctx.runQuery(internal.features.smsWeb.isProfileOwner, {
      profileId: args.profileId,
      subject: identity.subject,
    });
    if (!owns) return { success: false, error: "You do not have access to this phone profile." };
    return await ctx.runAction(api.actions.smsProviders.connectProvider, {
      userId: args.profileId,
      provider: args.provider,
      apiKey: args.apiKey,
      partnerId: args.partnerId,
      senderId: args.senderId,
    });
  },
});

type TopupResult = { success: boolean; error?: string; topupId?: string; message?: string };

// Start an M-Pesa top-up of the Bulk SMS wallet: the PIN prompt appears on the phone number you give.
// The wallet is NOT credited here, only when M-Pesa confirms payment (same server path as the app).
export const startTopup = action({
  args: {
    profileId: v.string(),
    phoneNumber: v.string(),
    amount: v.number(),
  },
  handler: async (ctx, args): Promise<TopupResult> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { success: false, error: "Not signed in." };
    const owns: boolean = await ctx.runQuery(internal.features.smsWeb.isProfileOwner, {
      profileId: args.profileId,
      subject: identity.subject,
    });
    if (!owns) return { success: false, error: "You do not have access to this phone profile." };
    return await ctx.runAction(api.actions.smsWallet.startTopup, {
      userId: args.profileId,
      phoneNumber: args.phoneNumber,
      amount: args.amount,
    });
  },
});
