import { v } from "convex/values";
import { query } from "../_generated/server";

// What the phone's Bulk SMS screen listens to while it is open. It returns one small piece of text
// that changes whenever the wallet, the History list (counts and status of the latest batches) or the
// connected providers change, from the app OR the website. The phone only uses it as a "something
// changed" trigger and then pulls the real data itself (same push-as-trigger pattern as the other
// app listeners). Like those listeners it identifies the user by userId only.
export const bulkSmsSignal = query({
  args: { userId: v.string() },
  handler: async (ctx, args): Promise<string> => {
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    const batches = await ctx.db
      .query("smsBatches")
      .withIndex("by_userId_and_source_and_createdAt", (q) => q.eq("userId", args.userId).eq("source", undefined))
      .order("desc")
      .take(50);
    const providers = await ctx.db
      .query("smsProviders")
      .withIndex("by_userId_and_provider", (q) => q.eq("userId", args.userId))
      .take(5);

    return [
      `w:${wallet?.balance ?? 0}:${wallet?.spent ?? ""}`,
      ...batches.map((b) => `b:${b._id}:${b.status}:${b.delivered}:${b.failed}:${b.refunded ?? 0}`),
      ...providers.map((p) => `p:${p.provider}:${p.isActive ? 1 : 0}:${p.testPassed ? 1 : 0}`),
    ].join("|");
  },
});
