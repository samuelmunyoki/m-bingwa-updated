"use node";

import crypto from "crypto";
import { v } from "convex/values";
import { action } from "../_generated/server";
import { internal } from "../_generated/api";

// Bulk SMS own-keys route: connect a user's own TextSMS account. The keys are tested with the
// provider, then stored encrypted (AES-256-GCM) with a secret that only lives in the server
// settings (SMS_KEYS_SECRET). Keys are never logged and never sent back to the app.
export const TEXTSMS_SEND_URL = "https://sms.textsms.co.ke/api/services/sendsms/";
const TEXTSMS_BALANCE_URL = "https://sms.textsms.co.ke/api/services/getbalance/";
// Bytewave: Bearer token in the header; replies are JSON { status: "success" | "error", message }.
export const BYTEWAVE_SEND_URL = "https://portal.bytewavenetworks.com/api/v3/sms/send";
const BYTEWAVE_BALANCE_URL = "https://portal.bytewavenetworks.com/api/v3/balance";
const TEST_TIMEOUT_MS = 15 * 1000;

const keyFromSecret = (secret: string) => crypto.createHash("sha256").update(secret).digest();

export const encryptCredentials = (value: object, secret: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyFromSecret(secret), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
};

export const decryptCredentials = (blob: string, secret: string): any => {
  const raw = Buffer.from(blob, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyFromSecret(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  return JSON.parse(plain.toString("utf8"));
};

type ConnectResult = {
  success: boolean;
  error?: string;
  maskedKey?: string;
  senderId?: string;
};

// Test the keys with the provider; only if they work, save them (encrypted) and make this the
// route used for sending.
export const connectProvider = action({
  args: {
    userId: v.string(),
    provider: v.union(v.literal("TEXTSMS"), v.literal("BYTEWAVE")),
    apiKey: v.string(),
    partnerId: v.optional(v.string()),
    senderId: v.string(),
  },
  handler: async (ctx, args): Promise<ConnectResult> => {
    const isBytewave = args.provider === "BYTEWAVE";
    const secret = process.env.SMS_KEYS_SECRET;
    if (!secret) {
      console.error("SMS_PROVIDER: SMS_KEYS_SECRET is not set on the server.");
      return { success: false, error: "Saving keys is not set up on the server yet. Please try again later." };
    }

    const apiKey = args.apiKey.trim();
    const partnerId = (args.partnerId ?? "").trim();
    const senderId = args.senderId.trim();
    if (!apiKey || !senderId || (!isBytewave && !partnerId)) {
      return { success: false, error: "Fill in every field to continue." };
    }

    const known = await ctx.runQuery(internal.features.smsProviders.userExists, { userId: args.userId });
    if (!known) {
      return { success: false, error: "User not found." };
    }

    // Test: ask the provider for the account balance with these keys (no text is sent).
    const providerName = isBytewave ? "Bytewave" : "TextSMS";
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TEST_TIMEOUT_MS);
    try {
      if (isBytewave) {
        const res = await fetch(BYTEWAVE_BALANCE_URL, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
          signal: ctl.signal,
        });
        let data: any = null;
        try {
          data = await res.json();
        } catch {
          // handled below
        }
        if (!res.ok || data?.status !== "success") {
          console.log(`SMS_PROVIDER: Bytewave refused a key test: http=${res.status} status=${data?.status} message=${data?.message}`);
          return { success: false, error: "The provider rejected these keys. Check them and try again." };
        }
      } else {
        const res = await fetch(TEXTSMS_BALANCE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apikey: apiKey, partnerID: partnerId }),
          signal: ctl.signal,
        });
        let data: any = null;
        try {
          data = await res.json();
        } catch {
          // handled below
        }
        const code = Number(data?.["response-code"]);
        if (!res.ok || code !== 200) {
          console.log(`SMS_PROVIDER: TextSMS refused a key test: http=${res.status} code=${data?.["response-code"]} desc=${data?.["response-description"]}`);
          return { success: false, error: "The provider rejected these keys. Check them and try again." };
        }
      }
    } catch {
      return { success: false, error: `Could not reach ${providerName} to test the keys. Check your internet and try again.` };
    } finally {
      clearTimeout(timer);
    }

    const maskedKey = "••••" + apiKey.slice(-4);
    await ctx.runMutation(internal.features.smsProviders.saveProvider, {
      userId: args.userId,
      provider: args.provider,
      encryptedCredentials: encryptCredentials(isBytewave ? { apiKey } : { apiKey, partnerId }, secret),
      maskedKey,
      senderId,
    });
    return { success: true, maskedKey, senderId };
  },
});
