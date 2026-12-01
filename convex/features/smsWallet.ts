import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import type { DatabaseReader } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { PRICE_PER_PART } from "./smsPricing";

// Bulk SMS wallet: top-up requests (M-Pesa STK push) and crediting. Money rules:
//  - the wallet is only ever credited inside creditTopup, once per top-up request
//  - a late success report still credits a request we had already given up on (FAILED), but
//    never one that is already PAID
// Prices/limits live here in one place.
const TOPUP_MIN = 10;
const TOPUP_MAX = 70000;
const MAX_TOPUP_REQUESTS_PER_HOUR = 5;
const PENDING_EXPIRY_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const round2 = (n: number) => Math.round(n * 100) / 100;

// Total ever spent on texts = charges minus refunds. It is kept on the wallet row so deleting a
// batch from History can never change it. A wallet from before that field existed gets it worked
// out once from its wallet history (call this BEFORE writing the new ledger line of the change).
export const spentSoFar = async (
  ctx: { db: DatabaseReader },
  wallet: Doc<"smsWallets"> | null,
  userId: string
): Promise<number> => {
  if (wallet && wallet.spent !== undefined) return wallet.spent;
  const rows = await ctx.db
    .query("smsWalletLedger")
    .withIndex("by_userId_and_createdAt", (q) => q.eq("userId", userId))
    .take(20000);
  let total = 0;
  for (const r of rows) {
    if (r.type === "DEBIT") total += r.amount;
    else if (r.type === "REFUND") total -= r.amount;
  }
  return round2(Math.max(0, total));
};

// Step 1 of a top-up: check the user and the amount, and record a PENDING request.
export const createTopupRequest = internalMutation({
  args: {
    userId: v.string(),
    phoneNumber: v.string(),
    amount: v.number(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    if (!Number.isInteger(args.amount)) {
      return { ok: false as const, error: "Enter a whole amount in KSh." };
    }
    if (args.amount < TOPUP_MIN) {
      return { ok: false as const, error: `Minimum top-up is KSh ${TOPUP_MIN}.` };
    }
    if (args.amount > TOPUP_MAX) {
      return { ok: false as const, error: `Maximum top-up is KSh ${TOPUP_MAX.toLocaleString("en-US")}.` };
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId))
      .first();
    if (!user) {
      return { ok: false as const, error: "User not found." };
    }
    const nowSeconds = Math.floor(now / 1000);
    // Same rule as the app's panel tiles: an active days-subscription OR a token balance.
    const hasDays = !!user.isSubscribed && !!user.subscriptionEnds && user.subscriptionEnds > nowSeconds;
    const hasTokens = (user.tokenBalance ?? 0) > 0;
    if (!hasDays && !hasTokens) {
      return { ok: false as const, error: "An active subscription or token balance is required to use Bulk SMS." };
    }

    // One waiting top-up at a time, and a small hourly cap, so nobody can pester strangers
    // with PIN prompts.
    const recent = await ctx.db
      .query("smsTopups")
      .withIndex("by_userId_and_createdAt", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(MAX_TOPUP_REQUESTS_PER_HOUR + 1);

    if (recent.some((t) => t.status === "PENDING" && now - t.createdAt < PENDING_EXPIRY_MS)) {
      return { ok: false as const, error: "You already have a top-up waiting. Finish it on your phone or wait a few minutes." };
    }
    if (recent.filter((t) => now - t.createdAt < HOUR_MS).length >= MAX_TOPUP_REQUESTS_PER_HOUR) {
      return { ok: false as const, error: "Too many top-up attempts. Please try again in a little while." };
    }

    const topupId = await ctx.db.insert("smsTopups", {
      userId: args.userId,
      amount: args.amount,
      phoneNumber: args.phoneNumber,
      status: "PENDING",
      createdAt: now,
    });
    return { ok: true as const, topupId };
  },
});

// Step 2: Safaricom accepted the PIN prompt. Remember its id on the request and add the
// matching row in mpesa_transactions (that is where the shared M-Pesa callback looks first).
export const attachCheckout = internalMutation({
  args: {
    topupId: v.id("smsTopups"),
    checkoutRequestID: v.string(),
    merchantRequestID: v.string(),
    resultCode: v.number(),
    resultDesc: v.string(),
    paymentMethod: v.string(),
    paymentAccount: v.string(),
  },
  handler: async (ctx, args) => {
    const topup = await ctx.db.get(args.topupId);
    if (!topup) return;

    await ctx.db.patch(args.topupId, {
      checkoutRequestID: args.checkoutRequestID,
      merchantRequestID: args.merchantRequestID,
    });

    await ctx.db.insert("mpesa_transactions", {
      merchantRequestID: args.merchantRequestID,
      checkoutRequestID: args.checkoutRequestID,
      resultCode: args.resultCode,
      resultDesc: args.resultDesc,
      phoneNumber: topup.phoneNumber,
      accountReference: "SMS Wallet",
      transactionDesc: "SMS wallet top-up",
      paymentMethod: args.paymentMethod,
      paymentAccount: args.paymentAccount,
      paymentFor: "SMS_WALLET",
      userId: topup.userId,
    });
  },
});

// Safaricom refused to even show the prompt.
export const failTopupToStart = internalMutation({
  args: { topupId: v.id("smsTopups"), reason: v.string() },
  handler: async (ctx, args) => {
    const topup = await ctx.db.get(args.topupId);
    if (topup && topup.status === "PENDING") {
      await ctx.db.patch(args.topupId, { status: "FAILED", resultDesc: args.reason });
    }
  },
});

// The ONLY place the wallet is credited. Safe to call any number of times for the same
// request (callback, status check, retries): only the first call after PENDING/FAILED/CANCELLED
// adds money.
export const creditTopup = internalMutation({
  args: {
    checkoutRequestID: v.string(),
    paidAmount: v.optional(v.number()), // what Safaricom says was paid (callback only)
    mpesaReceiptNumber: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const topup = await ctx.db
      .query("smsTopups")
      .withIndex("by_checkoutRequestID", (q) => q.eq("checkoutRequestID", args.checkoutRequestID))
      .first();
    if (!topup) return { credited: false as const, reason: "no such top-up" };
    if (topup.status === "PAID") return { credited: false as const, reason: "already paid" };

    const already = await ctx.db
      .query("smsWalletLedger")
      .withIndex("by_topupId", (q) => q.eq("topupId", topup._id))
      .first();
    if (already) return { credited: false as const, reason: "already in ledger" };

    const amount = args.paidAmount && args.paidAmount > 0 ? args.paidAmount : topup.amount;
    const now = Date.now();

    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", topup.userId))
      .first();
    const newBalance = round2((wallet?.balance ?? 0) + amount);
    if (wallet) {
      await ctx.db.patch(wallet._id, { balance: newBalance, updatedAt: now });
    } else {
      await ctx.db.insert("smsWallets", { userId: topup.userId, balance: newBalance, updatedAt: now });
    }

    const mismatch = amount !== topup.amount ? ` (requested KSh ${topup.amount}, paid KSh ${amount})` : "";
    await ctx.db.insert("smsWalletLedger", {
      userId: topup.userId,
      type: "TOPUP",
      amount,
      balanceAfter: newBalance,
      topupId: topup._id,
      note: `M-Pesa top-up${args.mpesaReceiptNumber ? " " + args.mpesaReceiptNumber : ""}${mismatch}`,
      createdAt: now,
    });

    await ctx.db.patch(topup._id, {
      status: "PAID",
      paidAt: now,
      mpesaReceiptNumber: args.mpesaReceiptNumber,
      resultDesc: "Paid",
    });
    return { credited: true as const, balance: newBalance };
  },
});

// A failed/cancelled result from M-Pesa. Never touches a request that is already PAID.
export const failTopup = internalMutation({
  args: {
    checkoutRequestID: v.string(),
    resultCode: v.number(),
    resultDesc: v.string(),
  },
  handler: async (ctx, args) => {
    const topup = await ctx.db
      .query("smsTopups")
      .withIndex("by_checkoutRequestID", (q) => q.eq("checkoutRequestID", args.checkoutRequestID))
      .first();
    if (!topup || topup.status !== "PENDING") return;
    // 1032 = the user cancelled the prompt
    await ctx.db.patch(topup._id, {
      status: args.resultCode === 1032 ? "CANCELLED" : "FAILED",
      resultDesc: args.resultDesc,
    });
  },
});

// Gave up waiting for M-Pesa's answer. A late success can still credit it (see creditTopup).
export const expireTopup = internalMutation({
  args: { topupId: v.id("smsTopups") },
  handler: async (ctx, args) => {
    const topup = await ctx.db.get(args.topupId);
    if (topup && topup.status === "PENDING") {
      await ctx.db.patch(args.topupId, { status: "FAILED", resultDesc: "No answer from M-Pesa (expired)" });
    }
  },
});

// Requests still waiting after 2 minutes: the ones the cron should ask Safaricom about.
export const listPendingToCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 2 * 60 * 1000;
    return await ctx.db
      .query("smsTopups")
      .withIndex("by_status_and_createdAt", (q) => q.eq("status", "PENDING").lt("createdAt", cutoff))
      .take(50);
  },
});

export const getWallet = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    return {
      balance: wallet?.balance ?? 0,
      spent: await spentSoFar(ctx, wallet, args.userId),
      pricePerPart: PRICE_PER_PART,
    };
  },
});

// What the app polls while the user is entering their PIN.
export const getTopupStatus = internalQuery({
  args: { userId: v.string(), topupId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("smsTopups", args.topupId);
    if (!id) return null;
    const topup = await ctx.db.get(id);
    if (!topup || topup.userId !== args.userId) return null;
    const wallet = await ctx.db
      .query("smsWallets")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    return {
      status: topup.status,
      amount: topup.amount,
      resultDesc: topup.resultDesc ?? null,
      balance: wallet?.balance ?? 0,
    };
  },
});
