"use node";

import { v } from "convex/values";
import {
  MPesaExpressRequest,
  MPesaExpressResponse,
  MPesaExpressError,
} from "./types";

import { action } from "../_generated/server";
import { api } from "../_generated/api";

export const initiateSTKPush = action({
  args: {
    phoneNumber: v.string(),
    amount: v.string(),
    accountReference: v.string(),
    transactionDesc: v.string(),
    paymentmethod: v.string(),
    paymentAccount: v.string()
  },
  handler: async (ctx, args): Promise<MPesaExpressResponse> => {
    const { phoneNumber, amount, accountReference, transactionDesc, paymentAccount, paymentmethod } = args;

    const url = "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest";

    try {
      const { accessToken } = await ctx.runAction(
        api.m_pesa.utils.generateOAuthToken
      );

      const date = new Date();
      const timestamp =
        date.getFullYear() +
        ("0" + (date.getMonth() + 1)).slice(-2) +
        ("0" + date.getDate()).slice(-2) +
        ("0" + date.getHours()).slice(-2) +
        ("0" + date.getMinutes()).slice(-2) +
        ("0" + date.getSeconds()).slice(-2);

      const short_code = "4151713";
      const passkey =
        "ec89dde86c2612cec7c04abcc92c1a96a513f810c85cac42d33a73841174f96f";

      const password = Buffer.from(short_code + passkey + timestamp).toString(
        "base64"
      );


      const requestBody: MPesaExpressRequest = {
        BusinessShortCode: short_code,
        Password: password,
        Timestamp: timestamp,
        TransactionType:
          paymentmethod === "TILL"
            ? "CustomerBuyGoodsOnline"
            : "CustomerPayBillOnline",
        Amount: amount,
        PartyA: phoneNumber,
        PartyB: paymentAccount,
        PhoneNumber: phoneNumber,
        CallBackURL: process.env.MPESA_CALLBACK_URL ?? "https://convex-backend.m-bingwa.com/stkpush/callback",
        AccountReference: accountReference,
        TransactionDesc: transactionDesc,
      };

      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const responseText = await response.text(); // Read once
      

      if (!response.ok) {
        throw new Error(`MPESA_ERROR: Status ${response.status}, Body: ${responseText}`);
      }

      const data = JSON.parse(responseText) as MPesaExpressResponse;
      
      // Force logging of success response
      if (data.ResponseCode !== "0") {
        throw new Error(`MPESA_REJECTED: Code ${data.ResponseCode}, Desc: ${data.ResponseDescription}`);
      }
     
      return data;
    } catch (error) {
      console.error("Error initiating STK push:", error);
      throw error;
    }
  },
});

// Asks Safaricom what happened to an earlier STK push (used when its callback never arrived).
// Returns { state: "paid" | "failed" | "processing", resultCode, resultDesc }.
export const queryStkPushStatus = action({
  args: { checkoutRequestID: v.string() },
  handler: async (
    ctx,
    args
  ): Promise<{ state: "paid" | "failed" | "processing"; resultCode: number; resultDesc: string }> => {
    const { accessToken } = await ctx.runAction(api.m_pesa.utils.generateOAuthToken);

    const date = new Date();
    const timestamp =
      date.getFullYear() +
      ("0" + (date.getMonth() + 1)).slice(-2) +
      ("0" + date.getDate()).slice(-2) +
      ("0" + date.getHours()).slice(-2) +
      ("0" + date.getMinutes()).slice(-2) +
      ("0" + date.getSeconds()).slice(-2);

    // Same shortcode and passkey as initiateSTKPush above.
    const short_code = "4151713";
    const passkey =
      "ec89dde86c2612cec7c04abcc92c1a96a513f810c85cac42d33a73841174f96f";
    const password = Buffer.from(short_code + passkey + timestamp).toString("base64");

    const response = await fetch("https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: short_code,
        Password: password,
        Timestamp: timestamp,
        CheckoutRequestID: args.checkoutRequestID,
      }),
    });

    const text = await response.text();
    let data: any = {};
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`STK query: unreadable reply (HTTP ${response.status})`);
    }

    // Safaricom answers an error while the customer is still deciding / the push is being processed.
    if (data.errorCode) {
      return { state: "processing", resultCode: -1, resultDesc: String(data.errorMessage ?? data.errorCode) };
    }

    const resultCode = parseInt(String(data.ResultCode), 10);
    if (Number.isNaN(resultCode)) {
      return { state: "processing", resultCode: -1, resultDesc: String(data.ResponseDescription ?? "") };
    }
    return {
      state: resultCode === 0 ? "paid" : "failed",
      resultCode,
      resultDesc: String(data.ResultDesc ?? ""),
    };
  },
});
