"use node";

import { v } from "convex/values";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { BYTEWAVE_SEND_URL, decryptCredentials, TEXTSMS_SEND_URL } from "./smsProviders";

// Background sender for Bulk SMS on the M-Bingwa built-in route (same SMS account as the app's
// other texts). Sends one number per call, in small groups, and records every result.
const GROUP_SIZE = 20;
const CALL_TIMEOUT_MS = 20 * 1000;
const RUN_LIMIT_MS = 8 * 60 * 1000; // an action may run 10 min; hand over before that
const BAD_GROUPS_BEFORE_GIVING_UP = 3;
// Users' Bulk SMS goes out under this promo sender ID, NEVER the transactional M-BINGWA
// one (SMS_SENDER_ID): promo traffic on the transactional ID could get it flagged and closed.
// The one exception is the admin's own Promo SMS (route SYSTEM), by the owner's decision.
// Settings (Convex dashboard): SMS_BULK_API_KEY, SMS_BULK_PARTNER_ID, and optionally
// SMS_BULK_SEND_ENDPOINT (defaults to the same address as the transactional account).
const BULK_SENDER_ID = "TechEagle"; // spelled exactly as the SMS company's panel shows it

type Outcome = "SENT" | "REJECTED" | "NOT_SENT" | "UNKNOWN";
type Result = { id: any; outcome: Outcome; providerMessageId?: string; reason?: string };

type Config = { apiKey: string; partnerID: string; senderId: string; endpoint: string; bytewave?: boolean };

// Bytewave (user's own account): Bearer token, JSON in, JSON { status: "success" | "error", message } out.
const sendOneBytewave = async (cfg: Config, message: string, m: { id: any; phone: string }): Promise<Result> => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
  try {
    const res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: m.phone,
        sender_id: cfg.senderId,
        type: [...message].some((c) => c.charCodeAt(0) > 0x7f) ? "unicode" : "plain",
        message,
      }),
      signal: ctl.signal,
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      // handled below
    }
    if (data?.status === "success") {
      const uid = data?.data?.uid;
      return { id: m.id, outcome: "SENT", providerMessageId: typeof uid === "string" ? uid : undefined };
    }
    if (res.status === 429 || res.status >= 500) {
      return { id: m.id, outcome: "NOT_SENT", reason: `SMS service error, HTTP ${res.status}` };
    }
    if (data?.status === "error" || (res.status >= 400 && data)) {
      console.log(`BULK_SMS bytewave rejected: http=${res.status} message=${data?.message}`);
      return { id: m.id, outcome: "REJECTED", reason: String(data?.message ?? `HTTP ${res.status}`) };
    }
    return { id: m.id, outcome: "UNKNOWN", reason: "Result unknown (unreadable reply from the SMS service)" };
  } catch (error: any) {
    if (error?.name === "AbortError") {
      return { id: m.id, outcome: "UNKNOWN", reason: "Result unknown (no answer from the SMS service in time)" };
    }
    return { id: m.id, outcome: "NOT_SENT", reason: "could not reach the SMS service" };
  } finally {
    clearTimeout(timer);
  }
};

const sendOne = async (cfg: Config, message: string, m: { id: any; phone: string }): Promise<Result> => {
  if (cfg.bytewave) return sendOneBytewave(cfg, message, m);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
  try {
    const res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apikey: cfg.apiKey,
        partnerID: cfg.partnerID,
        message,
        shortcode: cfg.senderId,
        mobile: m.phone,
      }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      return { id: m.id, outcome: "NOT_SENT", reason: `SMS service error, HTTP ${res.status}` };
    }
    let data: any;
    try {
      data = await res.json();
    } catch {
      return { id: m.id, outcome: "UNKNOWN", reason: "Result unknown (unreadable reply from the SMS service)" };
    }
    const entry = data?.responses?.[0];
    if (!entry) {
      return { id: m.id, outcome: "UNKNOWN", reason: "Result unknown (empty reply from the SMS service)" };
    }
    const code = Number(entry["response-code"]);
    if (code === 200 && entry.messageid !== undefined && entry.messageid !== null) {
      return { id: m.id, outcome: "SENT", providerMessageId: String(entry.messageid) };
    }
    console.log(`BULK_SMS rejected: code=${entry["response-code"]} desc=${entry["response-description"]}`);
    return {
      id: m.id,
      outcome: "REJECTED",
      reason: String(entry["response-description"] ?? `code ${entry["response-code"]}`),
    };
  } catch (error: any) {
    if (error?.name === "AbortError") {
      return { id: m.id, outcome: "UNKNOWN", reason: "Result unknown (no answer from the SMS service in time)" };
    }
    return { id: m.id, outcome: "NOT_SENT", reason: "could not reach the SMS service" };
  } finally {
    clearTimeout(timer);
  }
};

export const sendBatch = internalAction({
  args: { batchId: v.id("smsBatches") },
  handler: async (ctx, args) => {
    const claim = await ctx.runMutation(internal.features.smsBatches.claimBatch, { batchId: args.batchId });
    if (!claim.ok) return;
    const token = claim.token;
    const started = Date.now();

    const abandonAll = async (reason: string) => {
      let more = true;
      while (more) {
        const r = await ctx.runMutation(internal.features.smsBatches.abandonRemaining, {
          batchId: args.batchId,
          token,
          reason,
        });
        more = r.more;
      }
    };

    let cfg: Config | null = null;
    if (claim.route === "BUILTIN") {
      // Bulk SMS has its OWN account (partner ID + API key), separate from the transactional one.
      // Never fall back to SMS_API_KEY / SMS_PARTNER_ID: that account must not carry promo traffic.
      const apiKey = process.env.SMS_BULK_API_KEY;
      const partnerID = process.env.SMS_BULK_PARTNER_ID;
      const endpoint = process.env.SMS_BULK_SEND_ENDPOINT || process.env.SMS_SEND_ENDPOINT;
      if (apiKey && partnerID && endpoint) {
        cfg = { apiKey, partnerID, senderId: BULK_SENDER_ID, endpoint };
      } else {
        console.error("BULK_SMS: Bulk SMS settings (SMS_BULK_API_KEY / SMS_BULK_PARTNER_ID) are missing.");
      }
    } else if (claim.route === "SYSTEM") {
      const apiKey = process.env.SMS_API_KEY;
      const partnerID = process.env.SMS_PARTNER_ID;
      const senderId = process.env.SMS_SENDER_ID;
      const endpoint = process.env.SMS_SEND_ENDPOINT;
      if (apiKey && partnerID && senderId && endpoint) {
        cfg = { apiKey, partnerID, senderId, endpoint };
      } else {
        console.error("PROMO_SMS: system SMS settings are missing.");
      }
    } else if (claim.route === "TEXTSMS" || claim.route === "BYTEWAVE") {
      // Own-keys route: the user's own account, decrypted only here, only for this send.
      try {
        const secret = process.env.SMS_KEYS_SECRET;
        const stored = await ctx.runQuery(internal.features.smsProviders.getCredentials, {
          userId: claim.userId,
          provider: claim.route,
        });
        if (secret && stored) {
          const creds = decryptCredentials(stored.encryptedCredentials, secret);
          cfg =
            claim.route === "BYTEWAVE"
              ? { apiKey: String(creds.apiKey), partnerID: "", senderId: stored.senderId, endpoint: BYTEWAVE_SEND_URL, bytewave: true }
              : {
                  apiKey: String(creds.apiKey),
                  partnerID: String(creds.partnerId),
                  senderId: stored.senderId,
                  endpoint: TEXTSMS_SEND_URL,
                };
        } else {
          console.error("BULK_SMS: own-keys credentials or SMS_KEYS_SECRET missing.");
        }
      } catch {
        console.error("BULK_SMS: could not read the stored provider keys.");
      }
    }
    if (!cfg) {
      await abandonAll(claim.route === "BUILTIN" || claim.route === "SYSTEM" ? "SMS service not set up" : "your provider keys could not be used");
      await ctx.runMutation(internal.features.smsBatches.finishBatch, { batchId: args.batchId, token });
      return;
    }
    const config: Config = cfg;

    let badGroups = 0;
    while (true) {
      if (Date.now() - started > RUN_LIMIT_MS) {
        await ctx.runMutation(internal.features.smsBatches.releaseBatch, { batchId: args.batchId, token });
        await ctx.scheduler.runAfter(0, internal.actions.smsBatches.sendBatch, { batchId: args.batchId });
        return;
      }

      const group = await ctx.runMutation(internal.features.smsBatches.claimNextGroup, {
        batchId: args.batchId,
        token,
        limit: GROUP_SIZE,
      });
      if (group.stale) return; // another sender took over
      if (group.messages.length === 0) break;

      const results = await Promise.all(group.messages.map((m) => sendOne(config, m.text ?? claim.message, m)));
      await ctx.runMutation(internal.features.smsBatches.recordResults, {
        batchId: args.batchId,
        token,
        results,
      });

      // A whole group with nothing accepted = the SMS service is not working for us right now.
      if (results.every((r) => r.outcome !== "SENT")) {
        badGroups++;
        if (badGroups >= BAD_GROUPS_BEFORE_GIVING_UP) {
          console.error("BULK_SMS: giving up on batch, nothing accepted in the last groups", args.batchId);
          await abandonAll("SMS service not working");
          break;
        }
      } else {
        badGroups = 0;
      }
    }

    await ctx.runMutation(internal.features.smsBatches.finishBatch, { batchId: args.batchId, token });
  },
});

// ─── Delivery results ────────────────────────────────────────────────────────
// Cron: ask the SMS company (Bulk account) what happened to numbers it accepted. Only the one
// success word seen so far is acted on; any other reply is logged and the number is asked about
// again later, so we never wrongly tell a user their message failed.
const DELIVERED_CODE = 32;
const DELIVERED_WORD = "DeliveredToTerminal";
const DELIVERY_CHECKS_PER_RUN = 100;

export const checkDeliveries = internalAction({
  args: {},
  handler: async (ctx) => {
    // Each number is asked about on the account that sent it.
    const bulk = {
      apiKey: process.env.SMS_BULK_API_KEY,
      partnerID: process.env.SMS_BULK_PARTNER_ID,
      endpoint: process.env.SMS_BULK_DELIVERY_REPORT_ENDPOINT || process.env.SMS_DELIVERY_REPORT_ENDPOINT,
    };
    const system = {
      apiKey: process.env.SMS_API_KEY,
      partnerID: process.env.SMS_PARTNER_ID,
      endpoint: process.env.SMS_DELIVERY_REPORT_ENDPOINT,
    };
    const ready = (c: typeof bulk) => !!(c.apiKey && c.partnerID && c.endpoint);
    if (!ready(bulk) && !ready(system)) return;

    const due = await ctx.runQuery(internal.features.smsBatches.listDueDeliveryChecks, {
      limit: DELIVERY_CHECKS_PER_RUN,
    });
    if (due.length === 0) return;

    const seenUnknown = new Set<string>();
    const ask = async (m: { id: any; providerMessageId: string; system: boolean }) => {
      const account = m.system ? system : bulk;
      if (!ready(account)) return { id: m.id, outcome: "PENDING" as const };
      const { apiKey, partnerID, endpoint } = account;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
      try {
        const res = await fetch(endpoint!, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apikey: apiKey, partnerID, messageID: m.providerMessageId }),
          signal: ctl.signal,
        });
        if (!res.ok) return { id: m.id, outcome: "PENDING" as const };
        const data: any = await res.json();
        const status = data?.["delivery-status"];
        const word = String(data?.["delivery-description"] ?? "");
        // The status code 32 is NOT a delivery signal: the company sends 32 with "SentToNetwork" too
        // (seen for a phone that was switched off). Only the description word means delivered.
        if (Number(data?.["response-code"]) === 200 && word === DELIVERED_WORD) {
          return { id: m.id, outcome: "DELIVERED" as const };
        }
        const key = `${data?.["response-code"]}/${status}/${word || data?.["response-description"]}`;
        if (!seenUnknown.has(key)) {
          seenUnknown.add(key);
          console.log(`BULK_SMS delivery: not delivered yet or unknown reply: ${key}`);
        }
        return { id: m.id, outcome: "PENDING" as const };
      } catch {
        return { id: m.id, outcome: "PENDING" as const };
      } finally {
        clearTimeout(timer);
      }
    };

    const results: { id: any; outcome: "DELIVERED" | "FAILED" | "PENDING"; reason?: string }[] = [];
    for (let i = 0; i < due.length; i += GROUP_SIZE) {
      const group = due.slice(i, i + GROUP_SIZE);
      results.push(...(await Promise.all(group.map(ask))));
    }
    await ctx.runMutation(internal.features.smsBatches.recordDeliveryResults, { results });
  },
});

// DIAGNOSTIC (read-only, run by hand with `convex run`): asks the SMS company for the delivery report
// of ONE message and returns their full reply, so we can see exactly what they say for a text that
// is not delivered yet. Changes nothing in the database. Keys are never returned.
export const debugDeliveryReport = internalAction({
  args: { providerMessageId: v.string() },
  handler: async (_ctx, args) => {
    const apiKey = process.env.SMS_BULK_API_KEY;
    const partnerID = process.env.SMS_BULK_PARTNER_ID;
    const endpoint = process.env.SMS_BULK_DELIVERY_REPORT_ENDPOINT || process.env.SMS_DELIVERY_REPORT_ENDPOINT;
    if (!apiKey || !partnerID || !endpoint) return { error: "delivery report settings missing" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apikey: apiKey, partnerID, messageID: args.providerMessageId }),
        signal: ctl.signal,
      });
      const text = await res.text();
      let body: any = text;
      try {
        body = JSON.parse(text);
      } catch {
        // keep the raw text
      }
      const scrub = (s: string) => s.split(apiKey).join("[key]");
      return { http: res.status, body: JSON.parse(scrub(JSON.stringify(body))) };
    } catch (error: any) {
      return { error: error?.name === "AbortError" ? "no answer in time" : "could not reach the SMS company" };
    } finally {
      clearTimeout(timer);
    }
  },
});

// Safety net (cron): pick up batches nobody is working on.
export const resumeStuckBatches = internalAction({
  args: {},
  handler: async (ctx) => {
    const ids = await ctx.runQuery(internal.features.smsBatches.listResumable, {});
    for (const batchId of ids) {
      await ctx.scheduler.runAfter(0, internal.actions.smsBatches.sendBatch, { batchId });
    }
  },
});
