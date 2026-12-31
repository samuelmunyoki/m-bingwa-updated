// Admin-only gate: the caller is taken from their Clerk sign-in, never from an id they send.
import type { QueryCtx } from "./_generated/server";

export async function requireAdmin(ctx: QueryCtx): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not signed in.");
  const user = await ctx.db
    .query("users")
    .withIndex("by_user_id", (q) => q.eq("userId", identity.subject))
    .first();
  if (!user?.isAdmin) throw new Error("Unauthorized");
}
