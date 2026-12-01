"use node";

import { v } from "convex/values";
import { action, internalAction } from "../_generated/server";
import { api, internal } from "../_generated/api";

// 07XXXXXXXX / 01XXXXXXXX / +2547XXXXXXXX / 2547XXXXXXXX -> 2547XXXXXXXX (or 2541XXXXXXXX)
const normalizePhone = (raw: string): string | null => {
  const digits = raw.replace(/\D/g, "");
  let n = digits;
  if (n.startsWith("0") && n.length === 10) n = "254" + n.slice(1);
  else if (n.length === 9 && (n.startsWith("7") || n.startsWith("1"))) n = "254" + n;
  return /^254[17]\d{8}$/.test(n) ? n : null;
};

const EXPIRE_AFTER_MS = 30 * 60 * 1000;

// Starts a wallet top-up: records the request, then asks Safaricom to show the PIN prompt on
// the user's phone. The wallet is NOT credited here — only when M-Pesa confirms payment.
export const startTopup = action({
  args: {
    userId: v.string(),
    phoneNumber: v.string(),
    amount: v.number(),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ success: boolean; error?: string; topupId?: string; checkoutRequestID?: string; message?: string }> => {
    const phone = normalizePhone(args.phoneNumber);
    if (!phone) {
      return { success: false, error: "Enter a valid Safaricom number, e.g. 0712 345 678." };
    }

    const created = await ctx.runMutation(internal.features.smsWallet.createTopupRequest, {
      userId: args.userId,
      phoneNumber: phone,
      amount: args.amount,
    });
    if (!created.ok) {
      return { success: false, error: created.error };
    }

    // Same till/paybill as subscriptions.
    const settings = await ctx.runQuery(api.features.subscription_price.querySubscriptionSettings);
    if (!settings) {
      await ctx.runMutation(internal.features.smsWallet.failTopupToStart, {
        topupId: created.topupId,
        reason: "Payment settings not found",
      });
      return { success: false, error: "Top-up is not available right now. Please try again later." };
    }

    let stk;
    try {
      stk = await ctx.runAction(api.m_pesa.initializer.initiateSTKPush, {
        phoneNumber: phone,
        amount: String(args.amount),
        accountReference: "SMS Wallet",
        transactionDesc: "SMS wallet top-up",
        paymentmethod: settings.paymentMethod,
        paymentAccount: settings.paymentAccount,
      });
    } catch (error: any) {
      await ctx.runMutation(internal.features.smsWallet.failTopupToStart, {
        topupId: created.topupId,
        reason: String(error?.message ?? "STK push failed").slice(0, 200),
      });
      return { success: false, error: "Could not send the M-Pesa prompt. Please try again." };
    }

    await ctx.runMutation(internal.features.smsWallet.attachCheckout, {
      topupId: created.topupId,
      checkoutRequestID: stk.CheckoutRequestID,
      merchantRequestID: stk.MerchantRequestID,
      resultCode: parseFloat(stk.ResponseCode),
      resultDesc: stk.ResponseDescription,
      paymentMethod: settings.paymentMethod,
      paymentAccount: settings.paymentAccount,
    });

    return {
      success: true,
      topupId: created.topupId,
      checkoutRequestID: stk.CheckoutRequestID,
      message: stk.CustomerMessage,
    };
  },
});

// Cron safety net (every 2 minutes): for top-ups whose M-Pesa callback never arrived, ask
// Safaricom what happened. Paid -> credit; failed -> mark failed; still undecided after 30
// minutes -> give up (a late success can still credit it later).
export const checkPendingTopups = internalAction({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.runQuery(internal.features.smsWallet.listPendingToCheck, {});
    for (const topup of pending) {
      try {
        if (!topup.checkoutRequestID) {
          if (Date.now() - topup.createdAt > EXPIRE_AFTER_MS) {
            await ctx.runMutation(internal.features.smsWallet.expireTopup, { topupId: topup._id });
          }
          continue;
        }

        const result = await ctx.runAction(api.m_pesa.initializer.queryStkPushStatus, {
          checkoutRequestID: topup.checkoutRequestID,
        });

        if (result.state === "paid") {
          await ctx.runMutation(internal.features.smsWallet.creditTopup, {
            checkoutRequestID: topup.checkoutRequestID,
          });
        } else if (result.state === "failed") {
          await ctx.runMutation(internal.features.smsWallet.failTopup, {
            checkoutRequestID: topup.checkoutRequestID,
            resultCode: result.resultCode,
            resultDesc: result.resultDesc,
          });
        } else if (Date.now() - topup.createdAt > EXPIRE_AFTER_MS) {
          await ctx.runMutation(internal.features.smsWallet.expireTopup, { topupId: topup._id });
        }
      } catch (error: any) {
        console.error("SMS top-up check failed for", topup._id, error?.message);
      }
    }
  },
});
