import { v, ConvexError } from "convex/values";
import { mutation } from "../functions";
import { query, MutationCtx } from "../_generated/server";
import { BackendResponse } from "../../lib/custom_types";

const SAFAPP_OFF_MESSAGE = "SafApp is OFF on the phone — turn it ON in the app first, then enable this offer.";

// Unknown (phone never sent it) counts as OFF.
async function isSafAppSwitchOn(ctx: MutationCtx, userId: string): Promise<boolean> {
  const user = await ctx.db
    .query("users")
    .withIndex("by_user_id", (q) => q.eq("userId", userId))
    .first();
  return user?.safAppEnabled === true;
}

const patternStepArgs = v.object({
  stepIndex: v.number(),
  inputKey: v.string(),
  inputValue: v.string(),
  pattern: v.optional(v.string()),
  type: v.optional(v.string()),
  inputMode: v.optional(v.string()),
});

// Replaces (never appends to) a bundle's pattern-offer step recipe — delete-then-insert
// within the same mutation call so it's atomic and safe to call repeatedly without ever
// producing duplicate step rows.
async function replaceBundleSteps(
  ctx: MutationCtx,
  bundleId: string,
  userId: string,
  steps: { stepIndex: number; inputKey: string; inputValue: string; pattern?: string; type?: string; inputMode?: string }[]
) {
  const existingSteps = await ctx.db
    .query("patternOfferSteps")
    .withIndex("by_bundleId", (q) => q.eq("bundleId", bundleId))
    .collect();
  for (const step of existingSteps) {
    await ctx.db.delete(step._id);
  }
  for (const step of steps) {
    await ctx.db.insert("patternOfferSteps", { bundleId, userId, ...step });
  }
}

export const getAllBundles = query({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    // Two bounded queries total, regardless of how many bundles this user has — was previously
    // one query for the bundles PLUS one extra query per individual bundle (N+1), which is what
    // caused this to hang/time out for accounts with enough bundles. patternOfferSteps already
    // has a by_user index (see replaceBundleSteps above for the by_bundleId sibling), so all of
    // this user's steps can be fetched in one shot and grouped by bundleId in memory instead.
    const [bundles, allSteps] = await Promise.all([
      ctx.db
        .query("bundles")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .collect(),
      ctx.db
        .query("patternOfferSteps")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .collect(),
    ]);

    const stepsByBundleId = new Map<string, typeof allSteps>();
    for (const step of allSteps) {
      const existing = stepsByBundleId.get(step.bundleId);
      if (existing) {
        existing.push(step);
      } else {
        stepsByBundleId.set(step.bundleId, [step]);
      }
    }

    return bundles.map((bundle) => {
      const steps = stepsByBundleId.get(bundle._id.toString()) ?? [];
      return {
        ...bundle,
        patternSteps: steps
          .sort((a, b) => a.stepIndex - b.stepIndex)
          .map(({ stepIndex, inputKey, inputValue, pattern, type, inputMode }) => ({
            stepIndex, inputKey, inputValue, pattern, type, inputMode,
          })),
      };
    });
  },
});


export const createBundleFromAPI = mutation({
  args: {
    userId: v.string(),
    offerName: v.string(),
    duration: v.string(),
    bundlesUSSD: v.string(),
    price: v.number(),
    commission: v.optional(v.number()),
    status: v.union(v.literal("available"), v.literal("disabled")),
    isMultiSession: v.boolean(),
    isSimpleUSSD: v.boolean(),
    responseValidatorText: v.optional(v.string()),
    autoReschedule: v.optional(v.string()),
    dialingSIM: v.union(v.literal("SIM1"), v.literal("SIM2")),
    offerType: v.union(
      v.literal("Data"),
      v.literal("SMS"),
      v.literal("Minutes"),
      v.literal("Airtime"),
      v.literal("Bundles"),
      v.literal("Other")
    ),
    isPatternOffer: v.optional(v.boolean()),
    isSafAppOffer: v.optional(v.boolean()),
    safAppOfferId: v.optional(v.string()),
    patternSteps: v.optional(v.array(patternStepArgs)),
    // Set by the app's Smart Offers "Add" flow only (see addOrReplaceOffer /
    // queueNewBundleCreate on the Android side) — relaxes the name-duplicate rule below so a
    // catalog offer can be re-added at its original price after the user manually edited an
    // earlier copy's price away. Manual "Add Bundle" never sends this, so it keeps blocking on
    // name alone.
    source: v.optional(v.literal("smart_offer")),
    autoRetryEnabled: v.optional(v.boolean()),
    numberOfRetries: v.optional(v.number()),
    retryIntervalMinutes: v.optional(v.number()),
    timeoutSeconds: v.optional(v.number()),
    autoRetryConnectionProblems: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const {
      userId,
      offerName,
      duration,
      price,
      commission = 0,
      status,
      bundlesUSSD,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText = "",
      autoReschedule = "",
      dialingSIM,
      offerType,
      isPatternOffer = false,
      isSafAppOffer,
      safAppOfferId,
      patternSteps,
      source
    } = args;

    // Validation: Ensure only one of isMultiSession or isSimpleUSSD is true
    if (isMultiSession && responseValidatorText && responseValidatorText.trim() !== "") {
      const parts = responseValidatorText.split(",");
      if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
        return null;
      }
      
      // Validate step is a number
      if (isNaN(parseInt(parts[0].trim()))) {
        return null;
      }
    }
    // Name duplicates always block, UNLESS this is a Smart Offers re-add (source="smart_offer")
    // AND the existing same-named bundle is at a different price — that's a genuine second offer
    // (e.g. the user edited the first copy's price away, then re-added the catalog original), not
    // an accidental duplicate. Price duplicates only block if the existing bundle at that price is
    // currently ACTIVE — a disabled one is fine to share a price with (this is what lets an Offer
    // Time Config's inactive side sit disabled at the same price as its active sibling). Mirrors
    // BundleRepository.doesOfferAmountExist on the Android side — see
    // project_offer_time_config_feature memory.
    // Checks EVERY same-named bundle, not just the first one found — once 2+ bundles already
    // share a name (a legitimate Smart Offers variant scenario), checking only .first() let an
    // exact-duplicate slip through whenever Convex happened to return a differently-priced sibling
    // first. isExactDuplicate must be true only if ANY same-named bundle matches this exact price.
    const sameNameBundles = await ctx.db
      .query("bundles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("offerName"), offerName))
      .collect();

    if (sameNameBundles.length > 0) {
      const isExactDuplicate = sameNameBundles.some((b) => b.price === price);
      const allowedSmartOfferVariant = source === "smart_offer" && !isExactDuplicate;
      if (!allowedSmartOfferVariant) {
        return null;
      }
    }

    // Only check at all if THIS bundle is being saved as "available" — if it's being saved as
    // "disabled" (exactly what the Android app does when it already detected this same conflict
    // itself), there's nothing to reject: two bundles can share a price as long as at most one
    // is active, and this one isn't.
    const activePriceDuplicate = status !== "available" ? null : await ctx.db
      .query("bundles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) =>
        q.and(q.eq(q.field("price"), price), q.eq(q.field("status"), "available"))
      )
      .first();

    // Never reject on a price conflict — silently save this one as disabled instead, so the
    // caller (app or website) doesn't need to pre-compute this itself.
    const finalStatus = activePriceDuplicate ? "disabled" : status;

    try {
      const id = await ctx.db.insert("bundles", {
        userId,
        offerName,
        duration,
        price,
        commission,
        status: finalStatus,
        bundlesUSSD,
        isMultiSession,
        isSimpleUSSD,
        responseValidatorText,
        autoReschedule,
        dialingSIM,
        offerType,
        isPatternOffer,
        ...(isSafAppOffer !== undefined ? { isSafAppOffer } : {}),
        ...(safAppOfferId !== undefined ? { safAppOfferId } : {}),
        ...(args.autoRetryEnabled !== undefined ? { autoRetryEnabled: args.autoRetryEnabled } : {}),
        ...(args.numberOfRetries !== undefined ? { numberOfRetries: args.numberOfRetries } : {}),
        ...(args.retryIntervalMinutes !== undefined ? { retryIntervalMinutes: args.retryIntervalMinutes } : {}),
        ...(args.timeoutSeconds !== undefined ? { timeoutSeconds: args.timeoutSeconds } : {}),
        ...(args.autoRetryConnectionProblems !== undefined ? { autoRetryConnectionProblems: args.autoRetryConnectionProblems } : {}),
      });
      if (patternSteps && patternSteps.length > 0) {
        await replaceBundleSteps(ctx, id.toString(), userId, patternSteps);
      }
      return id.toString();
    } catch (error) {
      return null;
    }
  },
});



export const updateBundle = mutation({
  args: {
    id: v.id("bundles"),
    userId: v.string(),
    offerName: v.optional(v.string()),
    duration: v.optional(v.string()),
    bundlesUSSD: v.optional(v.string()),
    price: v.optional(v.number()),
    commission: v.optional(v.number()),
    status: v.optional(v.union(v.literal("available"), v.literal("disabled"))),
    isMultiSession: v.optional(v.boolean()),
    isSimpleUSSD: v.optional(v.boolean()),
    responseValidatorText: v.optional(v.string()),
    autoReschedule: v.optional(v.string()),
    dialingSIM: v.optional(v.union(v.literal("SIM1"), v.literal("SIM2"))),
    offerType: v.optional(v.union(
      v.literal("Data"),
      v.literal("SMS"),
      v.literal("Minutes"),
      v.literal("Airtime"),
      v.literal("Bundles"),
      v.literal("Other")
    )),
    isPatternOffer: v.optional(v.boolean()),
    isSafAppOffer: v.optional(v.boolean()),
    safAppOfferId: v.optional(v.string()),
    patternSteps: v.optional(v.array(patternStepArgs)),
    // Set only by the phone's HTTP handler: the phone enforces its own SafApp switch locally, so its
    // sync pushes must never be refused here (that would race the switch push). The website omits it.
    skipSafAppSwitchCheck: v.optional(v.boolean()),
    // Same meaning as createBundleFromAPI's source arg — set only by the app's Smart Offers
    // Replace path (BundleRepository.syncPendingSyncItems, when the bundle's local
    // pendingSyncSource=="smart_offer"). Must be destructured out below so it never leaks into
    // `updates` and gets patched onto the document — "source" isn't a bundles table field.
    source: v.optional(v.literal("smart_offer")),
  },
  handler: async (ctx, args) => {
    const { id, userId, offerName, price, isMultiSession, isSimpleUSSD, responseValidatorText, patternSteps, isPatternOffer, source, skipSafAppSwitchCheck, ...updates } = args;

    const existingBundle = await ctx.db.get(id);
    if (!existingBundle || existingBundle.userId !== userId) {
      return {
        status: "error",
        message: "Bundle not found or you don't have permission to update it.",
      } as BackendResponse;
    }

    // Website path: a SafApp offer cannot be switched to "available" while the phone's SafApp switch is OFF.
    if (
      !skipSafAppSwitchCheck &&
      existingBundle.isSafAppOffer &&
      updates.status === "available" &&
      existingBundle.status !== "available" &&
      !(await isSafAppSwitchOn(ctx, userId))
    ) {
      return { status: "error", message: SAFAPP_OFF_MESSAGE } as BackendResponse;
    }

    // Validation: Ensure only one of isMultiSession or isSimpleUSSD is true
    const finalIsMultiSession = isMultiSession !== undefined ? isMultiSession : existingBundle.isMultiSession;
    const finalIsSimpleUSSD = isSimpleUSSD !== undefined ? isSimpleUSSD : existingBundle.isSimpleUSSD;
    
    if (finalIsMultiSession && finalIsSimpleUSSD) {
      return {
        status: "error",
        message: "Bundle cannot be both Multi-session and Simple USSD. Please select only one option.",
      } as BackendResponse;
    }

    // If isMultiSession is false, responseValidatorText should be empty
    const finalResponseValidatorText = responseValidatorText !== undefined ? responseValidatorText : existingBundle.responseValidatorText;
    if (!finalIsMultiSession && finalResponseValidatorText && finalResponseValidatorText.trim() !== "") {
      return {
        status: "error",
        message: "Response Validator Text can only be set when Multi-session is enabled.",
      } as BackendResponse;
    }

    // Validate responseValidatorText format if provided
    if (finalIsMultiSession && finalResponseValidatorText && finalResponseValidatorText.trim() !== "") {
      const parts = finalResponseValidatorText.split(",");
      if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
        return {
          status: "error",
          message: "Response Validator Text must be in format: 'step,validation_text' (e.g., '3,250Mbs for 24 hours')",
        } as BackendResponse;
      }
      
      // Validate step is a number
      if (isNaN(parseInt(parts[0].trim()))) {
        return {
          status: "error",
          message: "Validator step must be a valid number.",
        } as BackendResponse;
      }
    }

    // Only check for a name collision when the name is actually CHANGING. The Android app always
    // sends offerName on every edit (even price-only edits, unchanged), so checking merely
    // "offerName present" — instead of "offerName different from what's already saved" — blocked
    // ANY edit to a bundle whose name happened to match another bundle, even edits that never
    // touched the name at all. Confirmed live: editing a price-only field on a bundle sharing its
    // name with another bundle got permanently rejected with this exact "already exists" message,
    // even though nothing about the name was being changed.
    if (offerName && offerName !== existingBundle.offerName) {
      // Checks EVERY same-named bundle, not just the first one found — see createBundleFromAPI's
      // matching fix for why .first() let real duplicates slip through once 2+ bundles share a name.
      const sameNameBundles = await ctx.db
        .query("bundles")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .filter((q) => q.and(q.neq(q.field("_id"), id), q.eq(q.field("offerName"), offerName)))
        .collect();

      if (sameNameBundles.length > 0) {
        // Same relaxation as createBundleFromAPI: a Smart Offers Replace is let through even on a
        // name match, as long as it's not also an exact price match with the colliding bundle.
        const effectivePrice = price !== undefined ? price : existingBundle.price;
        const isExactDuplicate = sameNameBundles.some((b) => b.price === effectivePrice);
        const allowedSmartOfferVariant = source === "smart_offer" && !isExactDuplicate;
        if (!allowedSmartOfferVariant) {
          return {
            status: "error",
            message: `A bundle with the name "${offerName}" already exists. Please choose a different name.`,
          } as BackendResponse;
        }
      }
    }

    // Price duplicates never block — if this bundle is ending up "available" and another bundle
    // at that price is also currently active, silently save THIS one as disabled instead. Two
    // bundles can share a price as long as at most one is active. Mirrors
    // BundleRepository.updateBundle's finalStatus logic on the Android side — see
    // project_offer_time_config_feature memory.
    if (price !== undefined) {
      const effectiveStatus = updates.status ?? existingBundle.status;
      if (effectiveStatus === "available") {
        const activePriceDuplicate = await ctx.db
          .query("bundles")
          .withIndex("by_user", (q) => q.eq("userId", userId))
          .filter((q) =>
            q.and(
              q.neq(q.field("_id"), id),
              q.eq(q.field("price"), price),
              q.eq(q.field("status"), "available")
            )
          )
          .first();

        if (activePriceDuplicate) {
          updates.status = "disabled";
        }
      }
    }

    console.log(`[MODE_DEBUG] updateBundle mutation received — id=${id} args.isMultiSession=${isMultiSession} args.isSimpleUSSD=${isSimpleUSSD} existingBundle.isMultiSession=${existingBundle.isMultiSession} finalIsMultiSession=${finalIsMultiSession} finalIsSimpleUSSD=${finalIsSimpleUSSD}`);
    try {
      // Every field here is included only if the caller actually sent it — same reasoning as the
      // isPatternOffer guard below, generalized: offerName/price/duration/etc are REQUIRED
      // (non-optional) in the bundles table schema, so patch()-ing them with `undefined` (e.g. a
      // caller like the mode-toggle bulk update, which only ever sends isMultiSession/isSimpleUSSD)
      // throws "missing required field" and the whole write is rejected — silently, from the
      // caller's point of view, since nothing here used to check for that (see the httpAction fix).
      await ctx.db.patch(id, {
        ...(offerName !== undefined ? { offerName } : {}),
        ...(price !== undefined ? { price } : {}),
        isMultiSession: finalIsMultiSession,
        isSimpleUSSD: finalIsSimpleUSSD,
        responseValidatorText: finalResponseValidatorText,
        ...Object.fromEntries(Object.entries(updates).filter(([, v]) => v !== undefined)),
        ...(isPatternOffer !== undefined ? { isPatternOffer } : {}),
      });
      if (patternSteps !== undefined) {
        await replaceBundleSteps(ctx, id.toString(), userId, patternSteps);
      }
      const afterPatch = await ctx.db.get(id);
      console.log(`[MODE_DEBUG] updateBundle AFTER patch — id=${id} stored isMultiSession=${afterPatch?.isMultiSession} stored isSimpleUSSD=${afterPatch?.isSimpleUSSD}`);
      return {
        status: "success",
        message: `Bundle updated successfully.`,
      } as BackendResponse;
    } catch (error) {
      console.log(`[MODE_DEBUG] updateBundle EXCEPTION — id=${id} error=${error}`);
      return {
        status: "error",
        message:
          "An error occurred while updating the bundle. Please try again later.",
      } as BackendResponse;
    }
  },
});



export const deleteBundle = mutation({
  args: { id: v.id("bundles"), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const existingBundle = await ctx.db.get(id);
    if (!existingBundle) {
      throw new Error("Bundle not found!");
    }
    if (existingBundle.userId !== userId) {
      throw new Error("Permission denied!");
    }
    await ctx.db.delete(id);
  },
});

export const deleteBundleFromAPI = mutation({
  args: { id: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const existingBundle = await ctx.db
      .query("bundles")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();
    if (!existingBundle) {
      // Already gone (e.g. already deleted elsewhere) — harmless no-op instead of throwing,
      // same pattern as deleteWatch in autoTopup.ts/bridgeAutoTopup.ts (2026-08-12).
      return { success: true, alreadyGone: true };
    }
    if (existingBundle.userId !== userId) {
      // Genuine authorization failure — keep throwing, this is not a "already gone" case.
      throw new Error("Permission denied");
    }
    await ctx.db.delete(existingBundle._id);
    return { success: true };
  },
});

export const toggleBundleStatus = mutation({
  args: { id: v.id("bundles"), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const bundle = await ctx.db.get(id);
    if (!bundle || bundle.userId !== userId) {
      throw new Error(
        "Bundle not found or you don't have permission to update it"
      );
    }
    const newStatus = bundle.status === "available" ? "disabled" : "available";
    if (bundle.isSafAppOffer && newStatus === "available" && !(await isSafAppSwitchOn(ctx, userId))) {
      throw new ConvexError(SAFAPP_OFF_MESSAGE);
    }
    await ctx.db.patch(id, { status: newStatus });
    return {
      status: "success",
      message: `Bundle ${newStatus === "available" ? "enabled" : "disabled"} successfully`,
      newStatus: newStatus
    };
  },
});

export const toggleBundleStatusFromAPI = mutation({
  args: { id: v.string(), userId: v.string() },
  handler: async (ctx, args) => {
    const { id, userId } = args;
    const bundle = await ctx.db
      .query("bundles")
      .filter((q) => q.eq(q.field("_id"), id))
      .first();
    
    if (!bundle || bundle.userId !== userId) {
      throw new Error(
        "Bundle not found or you don't have permission to update it"
      );
    }
    
    const newStatus = bundle.status === "available" ? "disabled" : "available";
    await ctx.db.patch(bundle._id, { status: newStatus });
    
    return {
      status: "success",
      message: `Bundle ${newStatus === "available" ? "enabled" : "disabled"} successfully`,
      newStatus: newStatus
    };
  },
});

// Called by the phone (via /api/safapp-switch/) whenever its SafApp switch changes, on SafApp page open
// and at app start. OFF also disables that user's SafApp offers so every view matches; ON changes no offer.
export const setSafAppSwitch = mutation({
  args: { userId: v.string(), enabled: v.boolean() },
  handler: async (ctx, { userId, enabled }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_user_id", (q) => q.eq("userId", userId))
      .first();
    if (!user) {
      return { status: "error", message: "User not found" } as BackendResponse;
    }
    await ctx.db.patch(user._id, { safAppEnabled: enabled });

    let disabledCount = 0;
    if (!enabled) {
      const bundles = await ctx.db
        .query("bundles")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
      for (const b of bundles) {
        if (b.isSafAppOffer && b.status !== "disabled") {
          await ctx.db.patch(b._id, { status: "disabled" });
          disabledCount++;
        }
      }
    }
    return { status: "success", enabled, disabledCount };
  },
});

// Saves only the Auto Retry settings, so a phone holding an older copy of an offer cannot overwrite
// its price or other fields. Ids that are not (yet) one of this user's offers are skipped.
export const setBundleRetrySettings = mutation({
  args: {
    userId: v.string(),
    items: v.array(
      v.object({
        bundleId: v.string(),
        autoRetryEnabled: v.boolean(),
        numberOfRetries: v.number(),
        retryIntervalMinutes: v.number(),
        timeoutSeconds: v.number(),
        autoRetryConnectionProblems: v.boolean(),
      })
    ),
  },
  handler: async (ctx, { userId, items }) => {
    const savedIds: string[] = [];
    for (const { bundleId, ...settings } of items) {
      const id = ctx.db.normalizeId("bundles", bundleId);
      if (!id) continue;
      const bundle = await ctx.db.get(id);
      if (!bundle || bundle.userId !== userId) continue;
      await ctx.db.patch(id, settings);
      savedIds.push(bundleId);
    }
    return { savedIds };
  },
});

export const generateUploadUrl = mutation(async (ctx) => {
  return await ctx.storage.generateUploadUrl();
});

export const getBundleByBundleID = query({
  args: {
    bundleId: v.string(),
  },
  handler: (ctx, args) => {
    return ctx.db
      .query("bundles")
      .filter((q) => q.eq(q.field("_id"), args.bundleId))
      .first();
  },
});

export const getBundleByUserAndNameOrPrice = query({
  args: {
    userId: v.string(),
    offerName: v.string(),
    price: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId, offerName } = args;

    // Returns EVERY bundle sharing this name, not just one — the caller (createBundle httpAction)
    // needs to know if ANY of them is also an exact price match, which a single .first() result
    // can't answer once 2+ bundles already share a name (a legitimate Smart Offers variant
    // scenario — see createBundleFromAPI's matching fix for the full story). The old OR-by-price
    // branch is dropped: the caller only ever acted on a name match anyway (it checked
    // existingBundle.offerName === offerName before doing anything with the result).
    const sameNameBundles = await ctx.db
      .query("bundles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("offerName"), offerName))
      .collect();

    return sameNameBundles;
  },
});

const BUNDLE_OFFER_TYPES = ["Data", "SMS", "Minutes", "Airtime", "Bundles", "Other"] as const;

// Copies (or re-copies, if already added) a Smart Offers catalog entry into the caller's own
// bundles — the web equivalent of SmartUssdViewModel.addOrReplaceOffer() on Android. Matches
// the existing bundle by price, same as the app: offer prices are unique in the catalog, so
// price is a safe identity key here (confirmed — offers can't share a price).
export const addOrReplaceFromCatalog = mutation({
  args: {
    userId: v.string(),
    offerId: v.id("serverPatternOffers"),
    // Defaults to the catalog's own price (today's behavior) when omitted. The Add-to-Offers
    // price-confirmation dialog can pass a different one — same overwrite-by-price rule either
    // way, no branching by what currently occupies that price. Mirrors the Android app's
    // SmartUssdViewModel.addOrReplaceOffer(targetPrice) — see its doc comment for the full
    // reasoning, including why a custom price leaves this catalog offer showing "Add to Offers"
    // again (computeState in SmartOffersMain.tsx matches purely by offer.price).
    targetPrice: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId, offerId } = args;

    const offer = await ctx.db.get(offerId);
    if (!offer || !offer.isActive) {
      return {
        status: "error",
        message: "Offer not found or no longer available.",
      } as BackendResponse;
    }

    const targetPrice = args.targetPrice ?? offer.price;

    const existing = await ctx.db
      .query("bundles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("price"), targetPrice))
      .first();
    const wasReplaced = existing !== null;

    // The catalog's offerType is free text (e.g. PatternOffersMain also allows "Custom"),
    // but bundles.offerType is a closed union — fall back to "Other" for anything that
    // doesn't match, rather than letting the mutation throw on an unrecognized value.
    const offerType = (BUNDLE_OFFER_TYPES as readonly string[]).includes(offer.offerType)
      ? (offer.offerType as (typeof BUNDLE_OFFER_TYPES)[number])
      : "Other";

    const bundleFields = {
      userId,
      offerName: offer.name,
      duration: existing?.duration ?? "N/A",
      bundlesUSSD: offer.ussdBaseCode,
      price: targetPrice,
      commission: existing?.commission ?? 0,
      status: "available" as const,
      isMultiSession: true,
      isSimpleUSSD: false,
      responseValidatorText: "",
      autoReschedule: existing?.autoReschedule ?? "",
      dialingSIM: existing?.dialingSIM ?? ("SIM1" as const),
      offerType,
      isPatternOffer: true,
    };

    const bundleId = existing ? existing._id : await ctx.db.insert("bundles", bundleFields);
    if (existing) {
      await ctx.db.patch(existing._id, bundleFields);
    }

    await replaceBundleSteps(
      ctx,
      bundleId.toString(),
      userId,
      offer.steps.map(({ stepIndex, inputKey, inputValue, pattern, type, inputMode }) => ({
        stepIndex, inputKey, inputValue, pattern, type, inputMode,
      }))
    );

    const isCustomPrice = targetPrice !== offer.price;
    const message = isCustomPrice
      ? `'${offer.name}' added to your offers at KES ${targetPrice}.`
      : wasReplaced
        ? `'${offer.name}' replaced in your offers.`
        : `'${offer.name}' added to your offers.`;

    return {
      status: "success",
      message,
      bundleId: bundleId.toString(),
      offerName: offer.name,
      wasReplaced,
      isCustomPrice,
    };
  },
});

export const getDuplicateBundle = query({
  args: {
    userId: v.string(),
    offerName: v.optional(v.string()),
    price: v.optional(v.number()),
    excludeId: v.id("bundles"),
  },
  handler: async (ctx, args) => {
    const { userId, offerName, price, excludeId } = args;

    // If neither offerName nor price is provided, no need to check for duplicates
    if (offerName === undefined && price === undefined) {
      return [];
    }

    // Returns EVERY matching bundle, not just one — the caller needs to know if ANY of them is
    // also an exact price match, which a single .first() result can't answer once 2+ bundles
    // already share a name (a legitimate Smart Offers variant scenario) — see
    // createBundleFromAPI's matching fix for the full story.
    const duplicateBundles = await ctx.db
      .query("bundles")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) =>
        q.and(
          q.neq(q.field("_id"), excludeId),
          q.or(
            offerName ? q.eq(q.field("offerName"), offerName) : q.eq(1, 0),
            price !== undefined ? q.eq(q.field("price"), price) : q.eq(1, 0)
          )
        )
      )
      .collect();

    return duplicateBundles;
  },
});