import { api, internal } from "../../_generated/api";
import { Id } from "../../_generated/dataModel";
import { httpAction } from "../../_generated/server";

// Helper function to create a standardized response format
const createResponse = (
  status: "success" | "error",
  data: any = null,
  error: string | null = null
) => {
  return new Response(
    JSON.stringify({
      status,
      data,
      error,
      timestamp: Date.now(),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
};

// HTTP action to download user data
export const downloadUserData = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    // Fetch fresh user data from dependencies
    const userData = await ctx.runQuery(api.users.getFullUserData, { userId });

    if (!userData?.user) {
      return createResponse("error", null, "User not found");
    }

    return createResponse("success", {
      user: userData.user,
      bundles: userData.bundles,
      stores: userData.stores,
      scheduledEvents: userData.scheduledEvents,
    });
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch user data");
  }
});

// HTTP Action for OTP Verification
export const verifyOtpCode = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.otpCode) {
    return createResponse("error", null, "Missing otpCode in request body");
  }

  try {
    const { otpCode, phoneNumber } = body;

    const response = await ctx.runMutation(api.features.otps.verifyOtp, {
      otpCode,
      phoneNumber,
    });

    if (response.success) {
      // On success, return the userId (or null if not provided).
      return createResponse("success", {
        message: response.message,
        userId: response.userId || null,
      });
    } else {
      // On failure, return null for userId.
      return createResponse("error", {
        message: response.message,
        userId: null,
      });
    }
  } catch (error: any) {
    console.error(error);
    return createResponse(
      "error",
      null,
      `Failed to verify OTP: ${error.message}`
    );
  }
});

// Offers older than this had their retry settings in retryConfigs; newer ones get the app's defaults.
const RETRY_PER_OFFER_FROM = Date.UTC(2026, 11, 9);

// For offers with no retry settings saved yet (reinstall / new phone), send the ones from the user's old
// retry configs: the newest config listing the offer, else the Default Config. Nothing is written.
async function fillRetrySettings(ctx: any, userId: string, bundles: any[]) {
  if (!bundles.some((b) => b.autoRetryEnabled === undefined)) return bundles;
  try {
    const configs: any[] = await ctx.runQuery(api.features.retryConfigs.getAllRetryConfigs, { userId });
    configs.sort((a, b) => b.updatedAt - a.updatedAt);
    const defaultConfig = configs.find((c) => c.name === "Default Config");
    return bundles.map((bundle) => {
      if (bundle.autoRetryEnabled !== undefined) return bundle;
      const config =
        configs.find((c) => c.selectedOffers.includes(bundle._id)) ??
        (bundle._creationTime < RETRY_PER_OFFER_FROM ? defaultConfig : undefined);
      if (!config) return bundle;
      return {
        ...bundle,
        autoRetryEnabled: config.autoRetryEnabled,
        numberOfRetries: config.numberOfRetries,
        retryIntervalMinutes: config.retryIntervalMinutes,
        timeoutSeconds: config.timeoutSeconds,
        autoRetryConnectionProblems: config.autoRetryConnectionProblems,
      };
    });
  } catch (error) {
    // The offers themselves must still download.
    console.error("fillRetrySettings failed:", error);
    return bundles;
  }
}

// HTTP action to get all bundles
export const getAllBundles = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const stored = await ctx.runQuery(api.features.bundles.getAllBundles, { userId });
    const bundles = await fillRetrySettings(ctx, userId, stored);
    return createResponse("success", { bundles }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch bundles");
  }
});

// HTTP Action for deleting Bundle with ID
export const deleteBundle = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.bundleId || !body.userId) {
    return createResponse(
      "error",
      null,
      "Missing bundleId or userId in request body"
    );
  }

  try {
    const { bundleId, userId } = body;

    await ctx.runMutation(api.features.bundles.deleteBundleFromAPI, {
      id: bundleId,
      userId,
    });

    return createResponse("success", null, "Bundle deleted successfully");
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

// HTTP Action for toggling Bundle status
export const toggleBundleStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.bundleId || !body.userId) {
    return createResponse(
      "error",
      null,
      "Missing bundleId or userId in request body"
    );
  }

  try {
    const { bundleId, userId } = body;

    const result = await ctx.runMutation(api.features.bundles.toggleBundleStatusFromAPI, {
      id: bundleId,
      userId,
    });

    return createResponse("success", { newStatus: result.newStatus }, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});


// HTTP Action for Bundle creation
export const createBundle = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed")
  }

  let body
  try {
    body = await request.json()
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body")
  }

  const {
    userId,
    offerName,
    duration,
    bundlesUSSD,
    price,
    commission = 0,
    status,
    isMultiSession,
    isSimpleUSSD,
    responseValidatorText = "",
    autoReschedule = "",
    dialingSIM,
    offerType = "Data",
    isPatternOffer = false,
    isSafAppOffer,
    safAppOfferId,
    patternSteps,
    source,
    autoRetryEnabled,
    numberOfRetries,
    retryIntervalMinutes,
    timeoutSeconds,
    autoRetryConnectionProblems
  } = body

  if (
    !userId ||
    !offerName ||
    !duration ||
    !bundlesUSSD ||
    price === undefined ||
    !status ||
    isMultiSession === undefined ||
    isSimpleUSSD === undefined ||
    !dialingSIM ||
    !offerType
  ) {
    return createResponse("error", null, "Missing required fields in request body")
  }

  if (source !== undefined && source !== "smart_offer") {
    return createResponse("error", null, "Invalid source. Must be 'smart_offer' if provided")
  }

  if (patternSteps !== undefined && !Array.isArray(patternSteps)) {
    return createResponse("error", null, "patternSteps must be an array")
  }

  if (isSafAppOffer !== undefined && typeof isSafAppOffer !== "boolean") {
    return createResponse("error", null, "isSafAppOffer must be a boolean")
  }
  if (safAppOfferId !== undefined && typeof safAppOfferId !== "string") {
    return createResponse("error", null, "safAppOfferId must be a string")
  }

  if (typeof price !== "number") {
    return createResponse("error", null, "Price must be a number")
  }

  if (commission !== undefined && typeof commission !== "number") {
    return createResponse("error", null, "Commission must be a number")
  }

  if (status !== "available" && status !== "disabled") {
    return createResponse("error", null, "Invalid status. Must be 'available' or 'disabled'")
  }

  if (dialingSIM !== "SIM1" && dialingSIM !== "SIM2") {
    return createResponse(
      "error",
      null,
      "Invalid dialingSIM. Must be 'SIM1' or 'SIM2'"
    );
  }

  const validOfferTypes = ["Data", "SMS", "Minutes", "Airtime", "Bundles", "Other"];
  if (!validOfferTypes.includes(offerType)) {
    return createResponse(
      "error",
      null,
      "Invalid offerType. Must be one of: Data, SMS, Minutes, Airtime, Bundles, Other"
    );
  }

  if (typeof isMultiSession !== "boolean") {
    return createResponse("error", null, "isMultiSession must be a boolean")
  }

  if (typeof isSimpleUSSD !== "boolean") {
    return createResponse("error", null, "isSimpleUSSD must be a boolean")
  }

  // Validation: Ensure only one of isMultiSession or isSimpleUSSD is true
  if (isMultiSession && isSimpleUSSD) {
    return createResponse(
      "error", 
      null, 
      "Bundle cannot be both Multi-session and Simple USSD. Please select only one option."
    )
  }

  // If isMultiSession is false, responseValidatorText should be empty
  if (!isMultiSession && responseValidatorText && responseValidatorText.trim() !== "") {
    return createResponse(
      "error", 
      null, 
      "Response Validator Text can only be set when Multi-session is enabled."
    )
  }

  // Validate responseValidatorText format if provided
  if (isMultiSession && responseValidatorText && responseValidatorText.trim() !== "") {
    const parts = responseValidatorText.split(",");
    if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
      return createResponse(
        "error", 
        null, 
        "Response Validator Text must be in format: 'step,validation_text' (e.g., '3,250Mbs for 24 hours')"
      )
    }
    
    // Validate step is a number
    if (isNaN(parseInt(parts[0].trim()))) {
      return createResponse(
        "error", 
        null, 
        "Validator step must be a valid number."
      )
    }
  }

  // Validate time format if provided (12-hour format)
  if (autoReschedule && autoReschedule.trim() !== "") {
    const timePattern = /^(0?[1-9]|1[0-2]):([0-5][0-9])\s?(am|pm|AM|PM)$/
    if (!timePattern.test(autoReschedule.trim())) {
      return createResponse("error", null, "autoReschedule must be in 12-hour format (HH:MM am/pm)")
    }
  }

  try {
    // Only the name blocks here — a price conflict is never rejected, createBundleFromAPI
    // silently saves this bundle as disabled instead when another active one shares the price.
    // Exception: a Smart Offers re-add (source="smart_offer") is allowed through even on a name
    // match, as long as it's not also an exact price match — see createBundleFromAPI for why.
    // Checks EVERY bundle sharing this name, not just one — once 2+ bundles already share a
    // name (a legitimate Smart Offers variant scenario), checking only one arbitrary match let a
    // real duplicate slip through whenever it happened to be a differently-priced sibling.
    const sameNameBundles = await ctx.runQuery(api.features.bundles.getBundleByUserAndNameOrPrice, {
      userId,
      offerName,
      price,
    })

    if (sameNameBundles.length > 0) {
      const isExactDuplicate = sameNameBundles.some((b) => b.price === price);
      const allowedSmartOfferVariant = source === "smart_offer" && !isExactDuplicate;
      if (!allowedSmartOfferVariant) {
        return createResponse(
          "error",
          null,
          `A bundle with the name "${offerName}" already exists. Please choose a different name.`,
        )
      }
    }

    const newBundleId = await ctx.runMutation(api.features.bundles.createBundleFromAPI, {
      userId,
      offerName,
      duration,
      price,
      commission,
      status,
      bundlesUSSD,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText,
      autoReschedule,
      dialingSIM,
      offerType,
      isPatternOffer,
      isSafAppOffer,
      safAppOfferId,
      patternSteps,
      source,
      autoRetryEnabled,
      numberOfRetries,
      retryIntervalMinutes,
      timeoutSeconds,
      autoRetryConnectionProblems
    })

    // createBundleFromAPI returns null when its own internal duplicate check rejects the create
    // (a second, independent safety net behind the check above) — that must be reported as a
    // real failure, not "success" with a null bundleId.
    if (newBundleId === null) {
      return createResponse(
        "error",
        null,
        `A bundle with the name "${offerName}" already exists. Please choose a different name.`,
      )
    }

    return createResponse("success", { bundleId: newBundleId }, "Bundle created successfully")
  } catch (error) {
    console.error("Error creating bundle:", error)
    return createResponse("error", null, "An error occurred while creating the bundle. Please try again later.")
  }
})

// HTTP action to get a store owner's custom offers
export const getCustomOffers = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const customOffers = await ctx.runQuery(api.features.customOffers.getCustomOffersByUserId, { userId });
    return createResponse("success", { customOffers }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch custom offers");
  }
});

// HTTP Action for custom offer creation
export const createCustomOffer = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, offerName, offerType, price, status = "available" } = body;

  if (!userId || !offerName || !offerType || price === undefined) {
    return createResponse("error", null, "Missing required fields: userId, offerName, offerType, price");
  }

  if (typeof price !== "number") {
    return createResponse("error", null, "Price must be a number");
  }

  const validOfferTypes = ["Data", "SMS", "Minutes"];
  if (!validOfferTypes.includes(offerType)) {
    return createResponse("error", null, "Invalid offerType. Must be one of: Data, SMS, Minutes");
  }

  if (status !== "available" && status !== "disabled") {
    return createResponse("error", null, "Invalid status. Must be 'available' or 'disabled'");
  }

  try {
    const newCustomOfferId = await ctx.runMutation(api.features.customOffers.createCustomOfferFromAPI, {
      userId,
      offerName,
      offerType,
      price,
      status,
    });
    return createResponse("success", { customOfferId: newCustomOfferId }, "Custom offer created successfully");
  } catch (error: any) {
    console.error("Error creating custom offer:", error);
    return createResponse("error", null, error.message ?? "An error occurred while creating the custom offer. Please try again later.");
  }
});

// HTTP Action for custom offer update
export const updateCustomOffer = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { id, userId, offerName, offerType, price, status } = body;

  if (!id || !userId) {
    return createResponse("error", null, "Missing required fields: id, userId");
  }

  try {
    const result = await ctx.runMutation(api.features.customOffers.updateCustomOfferFromAPI, {
      id,
      userId,
      offerName,
      offerType,
      price,
      status,
    });

    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }
    return createResponse("success", { message: result.message }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to update custom offer");
  }
});

// HTTP Action for deleting a custom offer
export const deleteCustomOffer = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.customOfferId || !body.userId) {
    return createResponse("error", null, "Missing customOfferId or userId in request body");
  }

  try {
    const { customOfferId, userId } = body;
    await ctx.runMutation(api.features.customOffers.deleteCustomOfferFromAPI, {
      id: customOfferId,
      userId,
    });
    return createResponse("success", null, "Custom offer deleted successfully");
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

// HTTP Action for toggling custom offer status
export const toggleCustomOfferStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.customOfferId || !body.userId) {
    return createResponse("error", null, "Missing customOfferId or userId in request body");
  }

  try {
    const { customOfferId, userId } = body;
    const result = await ctx.runMutation(api.features.customOffers.toggleCustomOfferStatusFromAPI, {
      id: customOfferId,
      userId,
    });
    return createResponse("success", { newStatus: result.newStatus }, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

// HTTP Action for Bundle update
export const updateBundle = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed")
  }

  let body
  try {
    body = await request.json()
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body")
  }

  const {
    id,
    userId,
    offerName,
    duration,
    bundlesUSSD,
    price,
    commission,
    status,
    isMultiSession,
    isSimpleUSSD,
    responseValidatorText,
    autoReschedule,
    dialingSIM,
    offerType,
    isPatternOffer,
    isSafAppOffer,
    safAppOfferId,
    patternSteps,
    source
  } = body

  if (!id || !userId) {
    return createResponse("error", null, "Missing required fields: id and userId")
  }

  if (source !== undefined && source !== "smart_offer") {
    return createResponse("error", null, "Invalid source. Must be 'smart_offer' if provided")
  }

  if (patternSteps !== undefined && !Array.isArray(patternSteps)) {
    return createResponse("error", null, "patternSteps must be an array")
  }
  if (isPatternOffer !== undefined && typeof isPatternOffer !== "boolean") {
    return createResponse("error", null, "isPatternOffer must be a boolean")
  }
  if (isSafAppOffer !== undefined && typeof isSafAppOffer !== "boolean") {
    return createResponse("error", null, "isSafAppOffer must be a boolean")
  }
  if (safAppOfferId !== undefined && typeof safAppOfferId !== "string") {
    return createResponse("error", null, "safAppOfferId must be a string")
  }

  // Validate id
  if (typeof id !== "string") {
    return createResponse("error", null, "Invalid id format")
  }

  // Validate optional fields
  if (offerName !== undefined && typeof offerName !== "string") {
    return createResponse("error", null, "offerName must be a string")
  }
  if (duration !== undefined && typeof duration !== "string") {
    return createResponse("error", null, "duration must be a string")
  }
  if (bundlesUSSD !== undefined && typeof bundlesUSSD !== "string") {
    return createResponse("error", null, "bundlesUSSD must be a string")
  }
  if (price !== undefined && typeof price !== "number") {
    return createResponse("error", null, "price must be a number")
  }
  if (commission !== undefined && typeof commission !== "number") {
    return createResponse("error", null, "commission must be a number")
  }
  if (dialingSIM !== undefined && dialingSIM !== "SIM1" && dialingSIM !== "SIM2") {
    return createResponse(
      "error",
      null,
      "Invalid dialingSIM. Must be 'SIM1' or 'SIM2'"
    );
  }
  if (status !== undefined && status !== "available" && status !== "disabled") {
    return createResponse("error", null, "status must be 'available' or 'disabled'")
  }
  if (isMultiSession !== undefined && typeof isMultiSession !== "boolean") {
    return createResponse("error", null, "isMultiSession must be a boolean")
  }
  if (isSimpleUSSD !== undefined && typeof isSimpleUSSD !== "boolean") {
    return createResponse("error", null, "isSimpleUSSD must be a boolean")
  }
  if (responseValidatorText !== undefined && typeof responseValidatorText !== "string") {
    return createResponse("error", null, "responseValidatorText must be a string")
  }
  if (autoReschedule !== undefined && typeof autoReschedule !== "string") {
    return createResponse("error", null, "autoReschedule must be a string")
  }
  if (offerType !== undefined) {
    const validOfferTypes = ["Data", "SMS", "Minutes", "Airtime", "Bundles", "Other"];
    if (!validOfferTypes.includes(offerType)) {
      return createResponse(
        "error",
        null,
        "Invalid offerType. Must be one of: Data, SMS, Minutes, Airtime, Bundles, Other"
      );
    }
  }

  // Validate time format if provided (12-hour format)
  if (autoReschedule && autoReschedule.trim() !== "") {
    const timePattern = /^(0?[1-9]|1[0-2]):([0-5][0-9])\s?(am|pm|AM|PM)$/
    if (!timePattern.test(autoReschedule.trim())) {
      return createResponse("error", null, "autoReschedule must be in 12-hour format (HH:MM am/pm)")
    }
  }

  try {
    const existingBundle = await ctx.runQuery(api.features.bundles.getBundleByBundleID, {
      bundleId: id,
    })
    
    if (!existingBundle) {
      return createResponse("error", null, "Bundle not found.")
    }
    if (existingBundle.userId !== userId) {
      return createResponse("error", null, "Permission denied.")
    }

    // Validation: Ensure only one of isMultiSession or isSimpleUSSD is true
    const finalIsMultiSession = isMultiSession !== undefined ? isMultiSession : existingBundle.isMultiSession;
    const finalIsSimpleUSSD = isSimpleUSSD !== undefined ? isSimpleUSSD : existingBundle.isSimpleUSSD;
    
    if (finalIsMultiSession && finalIsSimpleUSSD) {
      return createResponse(
        "error", 
        null, 
        "Bundle cannot be both Multi-session and Simple USSD. Please select only one option."
      )
    }

    // If isMultiSession is false, responseValidatorText should be empty
    const finalResponseValidatorText = responseValidatorText !== undefined ? responseValidatorText : existingBundle.responseValidatorText;
    if (finalIsMultiSession && finalResponseValidatorText && finalResponseValidatorText.trim() !== "") {
      const parts = finalResponseValidatorText.split(",");
      if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
        return createResponse(
          "error", 
          null, 
          "Response Validator Text must be in format: 'step,validation_text' (e.g., '3,250Mbs for 24 hours')"
        )
      }
      
      // Validate step is a number
      if (isNaN(parseInt(parts[0].trim()))) {
        return createResponse(
          "error", 
          null, 
          "Validator step must be a valid number."
        )
      }
    }
    
    // Only check for a name collision when the name is actually CHANGING. The Android app
    // always sends offerName on every edit (even price-only edits, unchanged), so checking
    // merely "offerName present" — instead of "offerName different from what's already saved" —
    // blocked ANY edit to a bundle whose name happened to match another bundle, even edits that
    // never touched the name at all. Confirmed live against this exact handler.
    // Only the name blocks here — a price conflict is never rejected, the updateBundle mutation
    // silently saves this bundle as disabled instead when another active one shares the price.
    // Exception: a Smart Offers Replace (source="smart_offer") is allowed through even on a name
    // match, as long as it's not also an exact price match — see the updateBundle mutation for why.
    if (offerName && offerName !== existingBundle.offerName) {
      const duplicateBundles = await ctx.runQuery(api.features.bundles.getDuplicateBundle, {
        userId,
        offerName,
        excludeId: id as Id<"bundles">,
      })

      if (duplicateBundles.length > 0) {
        const effectivePrice = price !== undefined ? price : existingBundle.price;
        const isExactDuplicate = duplicateBundles.some((b) => b.price === effectivePrice);
        const allowedSmartOfferVariant = source === "smart_offer" && !isExactDuplicate;
        if (!allowedSmartOfferVariant) {
          return createResponse(
            "error",
            null,
            `A bundle with the name "${offerName}" already exists. Please choose a different name.`,
          )
        }
      }
    }

    console.log(`[MODE_DEBUG] httpAction updateBundle — id=${id} raw body.isMultiSession=${isMultiSession} raw body.isSimpleUSSD=${isSimpleUSSD} finalIsMultiSession=${finalIsMultiSession} finalIsSimpleUSSD=${finalIsSimpleUSSD}`);
    const mutationResult = await ctx.runMutation(api.features.bundles.updateBundle, {
      id: id as Id<"bundles">,
      userId: userId,
      bundlesUSSD: bundlesUSSD,
      duration: duration,
      offerName: offerName,
      price: price,
      commission: commission,
      status: status,
      isMultiSession: finalIsMultiSession,
      isSimpleUSSD: finalIsSimpleUSSD,
      responseValidatorText: finalResponseValidatorText,
      autoReschedule: autoReschedule,
      dialingSIM: dialingSIM,
      offerType: offerType,
      isPatternOffer: isPatternOffer,
      isSafAppOffer: isSafAppOffer,
      safAppOfferId: safAppOfferId,
      patternSteps: patternSteps,
      source: source,
      // The phone enforces its own SafApp switch locally; its sync pushes must not be refused here.
      skipSafAppSwitchCheck: true
    })

    // The mutation can fail internally (e.g. a schema validation error) and return
    // status:"error" without throwing — this used to be silently discarded, always reporting
    // "success" to the caller regardless of what actually happened in the database.
    if (mutationResult?.status !== "success") {
      return createResponse("error", null, mutationResult?.message ?? "Failed to update bundle.")
    }

    return createResponse("success", null, "Bundle updated successfully")
  } catch (error) {
    console.error("Error updating bundle:", error)
    return createResponse("error", null, "An error occurred while updating the bundle. Please try again later.")
  }
})

// HTTP action to get all transactions by userId
// HTTP action to get all transactions by storeOwnerId
export const getStoreOwnerTransactions = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const storeOwnerId = url.searchParams.get("storeOwnerId");

  if (!storeOwnerId) {
    return createResponse("error", null, "Missing storeOwnerId parameter");
  }

  try {
    // Fetch all transactions for the store owner
    const transactions = await ctx.runQuery(api.features.transactions.getTransactionsByStoreOwnerId, { storeOwnerId });

    return createResponse("success", { transactions }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch transactions");
  }
});

// HTTP action to create a store owner transaction
export const createStoreOwnerTransaction = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const {
    storeId,
    storeOwnerId,
    bundlesID,
    bundlesPrice,
    payingNumber,
    receivingNumber,
    paymentMethod,
    paymentAccount,
    CheckoutRequestID
  } = body;

  // Validate required fields
  if (!storeId || !storeOwnerId || !bundlesID || bundlesPrice === undefined ||
      !payingNumber || !receivingNumber || !paymentMethod || !paymentAccount || !CheckoutRequestID) {
    return createResponse(
      "error",
      null,
      "Missing required fields: storeId, storeOwnerId, bundlesID, bundlesPrice, payingNumber, receivingNumber, paymentMethod, paymentAccount, CheckoutRequestID"
    );
  }

  // Validate bundlesPrice is a number
  if (typeof bundlesPrice !== "number") {
    return createResponse("error", null, "bundlesPrice must be a number");
  }

  // Validate payment method
  if (!["TILL", "PAYBILL"].includes(paymentMethod)) {
    return createResponse("error", null, "Invalid paymentMethod. Must be 'TILL' or 'PAYBILL'");
  }

  try {
    await ctx.runMutation(api.features.transactions.createBundlesTransaction, {
      storeId,
      storeOwnerId,
      bundlesID,
      bundlesPrice,
      payingNumber,
      receivingNumber,
      paymentMethod,
      paymentAccount,
      CheckoutRequestID
    });

    return createResponse("success", { message: "Transaction created successfully" }, null);
  } catch (error: any) {
    console.error("Error creating transaction:", error);
    return createResponse("error", null, error.message || "Failed to create transaction");
  }
});

// HTTP action to update a store owner transaction status
export const updateStoreOwnerTransaction = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { checkoutRequestID, paymentStatus } = body;

  // Validate required fields
  if (!checkoutRequestID || !paymentStatus) {
    return createResponse(
      "error",
      null,
      "Missing required fields: checkoutRequestID, paymentStatus"
    );
  }

  // Validate payment status
  const validStatuses = ["PENDING", "CANCELLED", "TIMEDOUT", "CONFIRMED", "ERRORED"];
  if (!validStatuses.includes(paymentStatus)) {
    return createResponse(
      "error",
      null,
      "Invalid paymentStatus. Must be one of: PENDING, CANCELLED, TIMEDOUT, CONFIRMED, ERRORED"
    );
  }

  try {
    await ctx.runMutation(api.features.transactions.updateTransactionStatus, {
      checkoutRequestID,
      paymentStatus
    });

    return createResponse("success", { message: "Transaction status updated successfully" }, null);
  } catch (error: any) {
    console.error("Error updating transaction status:", error);
    return createResponse("error", null, error.message || "Failed to update transaction status");
  }
});

// HTTP action to delete all store owner transactions
export const deleteAllStoreOwnerTransactions = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const storeOwnerId = url.searchParams.get("storeOwnerId");
  const limitParam = url.searchParams.get("limit");
  
  if (!storeOwnerId) {
    return createResponse("error", null, "Missing storeOwnerId parameter");
  }

  // Parse limit parameter (default to 20 if not provided or invalid)
  let limit = 20;
  if (limitParam) {
    const parsedLimit = parseInt(limitParam, 10);
    if (!isNaN(parsedLimit) && parsedLimit > 0 && parsedLimit <= 100) {
      limit = parsedLimit;
    }
  }

  try {
    const result = await ctx.runMutation(api.features.transactions.deleteAllStoreOwnerTransactions, {
      storeOwnerId,
      limit
    });

    return createResponse("success", { 
      message: result.message, 
      deletedCount: result.deletedCount,
      hasMore: result.hasMore,
      totalProcessed: result.totalProcessed
    }, null);
  } catch (error: any) {
    console.error("Error deleting store owner transactions:", error);
    return createResponse("error", null, error.message || "Failed to delete store owner transactions");
  }
});

// HTTP action to get store owner transaction count
export const getStoreOwnerTransactionCount = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const storeOwnerId = url.searchParams.get("storeOwnerId");

  if (!storeOwnerId) {
    return createResponse("error", null, "Missing storeOwnerId parameter");
  }

  try {
    const result = await ctx.runQuery(api.features.transactions.getStoreOwnerTransactionCount, {
      storeOwnerId
    });

    return createResponse("success", result, null);
  } catch (error: any) {
    console.error("Error getting store owner transaction count:", error);
    return createResponse("error", null, error.message || "Failed to get transaction count");
  }
});

// HTTP action to fetch all users
export const getAllUsers = httpAction(async (ctx, request) => {
  try {
    const users = await ctx.runQuery(api.users.getAllUsers, {});
    return createResponse("success", { users }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch users");
  }
});

// HTTP action to get Store by name
export const getStoreByStoreName = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const storeName = url.searchParams.get("storeName");

  if (!storeName) {
    return createResponse("error", null, "Missing storeName parameter");
  }

  try {
    // Call the correct API function
    const storeData = await ctx.runQuery(api.features.stores.getStoreByStoreName, { 
      storeName 
    });
    
    if (!storeData) {
      return createResponse("error", null, "Store not found");
    }
    
    return createResponse("success", storeData, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch store");
  }
});

// HTTP action to get store by userId
export const getStoreByUserId = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  console.log("🏪 getStoreByUserId called");
  console.log("userId:", userId);

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    console.log("Calling api.features.stores.getStore...");
    const store = await ctx.runQuery(api.features.stores.getStore, { userId });
    
    console.log("Store query result:", store);
    console.log("Store is null:", store === null);
    console.log("Store is undefined:", store === undefined);
    
    if (!store) {
      // FIXED: Return null instead of error when no store exists
      console.log("No store found - returning null");
      return new Response(JSON.stringify(null), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }
    
    console.log("Store found, returning store data");
    console.log("Store details:", {
      _id: store._id,
      storeName: store.storeName,
      storeOwnerId: store.storeOwnerId,
      status: store.status
    });
    
    // Return the store directly, not wrapped in a data object
    return new Response(JSON.stringify(store), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  } catch (error) {
    console.error("Exception in getStoreByUserId:", error);
    return createResponse("error", null, "Failed to fetch store");
  }
});

// HTTP action to update a store
export const updateStore = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { 
    userId, 
    storeName, 
    status, 
    statusDescription, 
    paymentAccount, 
    paymentMethod 
  } = body;

  // Validate required fields
  if (!userId || !storeName || !status || !paymentAccount || !paymentMethod) {
    return createResponse("error", null, "Missing required fields");
  }

  // Validate status
  if (!["available", "disabled", "maintenance"].includes(status)) {
    return createResponse("error", null, "Invalid status. Must be 'available', 'disabled', or 'maintenance'");
  }

  // Validate payment method
  if (!["TILL", "PAYBILL"].includes(paymentMethod)) {
    return createResponse("error", null, "Invalid paymentMethod. Must be 'TILL' or 'PAYBILL'");
  }

  try {
    const result = await ctx.runMutation(api.features.stores.updateStore, {
      userId,
      storeName,
      status,
      statusDescription: statusDescription || "",
      paymentAccount,
      paymentMethod
    });

    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }

    return createResponse("success", { message: result.message }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to update store");
  }
});

// HTTP action to delete a store
export const deleteStore = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  // CHANGED: Get userId from query parameter instead of body
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  console.log("🗑️ DELETE STORE called");
  console.log("userId from query:", userId);

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    await ctx.runMutation(api.features.stores.deleteStore, { userId });
    return createResponse("success", { message: "Store deleted successfully" }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to delete store");
  }
});

// HTTP action to create a store
export const createStore = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { 
    userId, 
    storeName, 
    status = "available", 
    statusDescription = "", 
    paymentAccount, 
    paymentMethod 
  } = body;

  if (!userId || !storeName || !paymentAccount || !paymentMethod) {
    return createResponse("error", null, "Missing required fields: userId, storeName, paymentAccount, paymentMethod");
  }

  // Validate status
  if (!["available", "disabled", "maintenance"].includes(status)) {
    return createResponse("error", null, "Invalid status. Must be 'available', 'disabled', or 'maintenance'");
  }

  // Validate payment method
  if (!["TILL", "PAYBILL"].includes(paymentMethod)) {
    return createResponse("error", null, "Invalid paymentMethod. Must be 'TILL' or 'PAYBILL'");
  }

  try {
    const result = await ctx.runMutation(api.features.stores.createStore, {
      userId,
      storeName,
      status,
      statusDescription,
      paymentAccount,
      paymentMethod
    });

    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }

    return createResponse("success", { message: result.message }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to create store");
  }
});

export const getUserByEmailHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const email = url.searchParams.get("email");

  if (!email) {
    return createResponse("error", null, "Missing email parameter");
  }

  try {
    const user = await ctx.runQuery(api.users.getUserByEmail, { email });
    if (!user) {
      return createResponse("success", null, null);
    }
    return createResponse("success", {
      userId: user.userId,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber,
    }, null);
  } catch (error) {
    return createResponse("error", null, "Failed to fetch user");
  }
});

//Tony exposed these two functions on 2025-07-26 to be accessed via HTTP from the Android app
// This function adds a phone number to the blacklist

export const createUserIfNotExists = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    const errorResponse = {
      status: "error",
      message: "Method not allowed",
      userId: null,
      isNewUser: false
    };
    return new Response(JSON.stringify(errorResponse), {
      status: 405,
      headers: { "Content-Type": "application/json" }
    });
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    const errorResponse = {
      status: "error",
      message: "Invalid JSON body",
      userId: null,
      isNewUser: false
    };
    return new Response(JSON.stringify(errorResponse), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  const { phoneNumber, name, email, userId } = body;

  if (!phoneNumber) {
    const errorResponse = {
      status: "error",
      message: "Missing phoneNumber in request body",
      userId: null,
      isNewUser: false
    };
    return new Response(JSON.stringify(errorResponse), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  // Validate phone number format (basic validation)
  if (typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    const errorResponse = {
      status: "error",
      message: "Invalid phoneNumber format",
      userId: null,
      isNewUser: false
    };
    return new Response(JSON.stringify(errorResponse), {
      status: 400,
      headers: { "Content-Type": "application/json" }
    });
  }

  try {
    console.log("createUserIfNotExists HTTP called");
    console.log("phoneNumber:", phoneNumber);
    console.log("name:", name);
    console.log("email:", email);
    
    // Call your Convex mutation
    const result = await ctx.runMutation(api.users.createUserIfNotExists, {
      phoneNumber,
      name,
      email,
      userId: userId || undefined,
    });
    
    console.log("=== MUTATION RESULT ===");
    console.log("Raw result:", JSON.stringify(result, null, 2));
    console.log("Result status:", result?.status);
    console.log("Result userId:", result?.userId);
    console.log("Result isNewUser:", result?.isNewUser);
    console.log("=== END MUTATION RESULT ===");
    
    // Return the result directly (don't wrap in another data object)
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  } catch (error) {
    console.error("Exception in createUserIfNotExists:", error);
    
    const errorResponse = {
      status: "error",
      message: "Internal server error",
      userId: null,
      isNewUser: false
    };
    
    return new Response(JSON.stringify(errorResponse), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS", 
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }
});

// HTTP action to get userId by phone number (for login after OTP verification)
export const getUserIdByPhone = httpAction(async (ctx, request) => {
  console.log("🌐 getUserIdByPhone HTTP ACTION called in handlers.ts");

  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  console.log("Request URL:", request.url);
  console.log("Extracted phoneNumber:", phoneNumber);

  if (!phoneNumber) {
    console.log("❌ Missing phoneNumber parameter");
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  // Validate phone number format
  if (typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    console.log("❌ Invalid phoneNumber format");
    return createResponse("error", null, "Invalid phoneNumber format");
  }

  try {
    console.log("📞 Calling ctx.runQuery with phoneNumber:", phoneNumber);
    
    // Call your Convex query
    const result = await ctx.runQuery(api.users.getUserIdByPhone, {
      phoneNumber
    });

    console.log("=== QUERY RESULT FROM users.ts ===");
    console.log("Raw result:", JSON.stringify(result, null, 2));
    console.log("Result type:", typeof result);
    console.log("Result status:", result?.status);
    console.log("Result userId:", result?.userId);
    console.log("Result name:", result?.name);
    console.log("Result email:", result?.email);
    console.log("Result phoneNumber:", result?.phoneNumber);
    console.log("=== END QUERY RESULT ===");
    
    if (result && result.status === "success") {
      console.log("✅ Success result from Convex:");
      console.log("- userId:", result.userId);
      console.log("- name:", result.name);
      console.log("- email:", result.email);
      console.log("- phoneNumber:", result.phoneNumber);

      // CRITICAL FIX: Make sure we're extracting the right fields
      const responseData = {
        status: "success",
        userId: result.userId,
        name: result.name,
        email: result.email,
        phoneNumber: result.phoneNumber
      };
      
      console.log("=== HTTP RESPONSE DATA ===");
      console.log("Creating response with data:", JSON.stringify(responseData, null, 2));
      console.log("ResponseData userId:", responseData.userId);
      console.log("=== END HTTP RESPONSE DATA ===");
      
      // Return the full response data, not wrapped in another data object
      return new Response(JSON.stringify(responseData), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    } else {
      console.log("❌ Query returned error status or no result");
      console.log("Result status:", result?.status);
      console.log("Result message:", result?.message);
      
      const errorResponse = {
        status: "error",
        message: result?.message || "User not found",
        userId: null,
        name: null,
        email: null,
        phoneNumber: null
      };
      
      return new Response(JSON.stringify(errorResponse), {
        status: 200, // Still return 200 OK for application-level errors
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }
  } catch (error) {
    console.error("❌ Exception in getUserIdByPhone HTTP action:", error);
    
    const errorResponse = {
      status: "error",
      message: "Internal server error",
      userId: null,
      name: null,
      email: null,
      phoneNumber: null
    };
    
    return new Response(JSON.stringify(errorResponse), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }
});

export const testLogging = httpAction(async (ctx, request) => {
  console.log("🚨 TEST LOG - This should appear in Convex console!");
  console.log("🚨 Current timestamp:", new Date().toISOString());
  console.log("🚨 Request URL:", request.url);
  
  return createResponse("success", { 
    message: "Test logging function called",
    timestamp: new Date().toISOString()
  }, null);
});


// HTTP action to create a new mpesa message
export const createMpesaMessage = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, name, amount, phoneNumber, senderId, time, transactionId, processed, fullMessage, processResponse, offerName, processedUSSD, mpesaDate, scheduledRetryAt } = body;

  if (!userId || !name || amount === undefined || !phoneNumber || !senderId || time === undefined) {
    return createResponse("error", null, "Missing required fields: userId, name, amount, phoneNumber, senderId, time");
  }

  if (typeof amount !== "number") {
    return createResponse("error", null, "Amount must be a number");
  }

  if (typeof time !== "number") {
    return createResponse("error", null, "Time must be a number (timestamp)");
  }

  // Validate processed field if provided
  if (processed && !["pending", "successful", "failed", "not-viable"].includes(processed)) {
    return createResponse("error", null, "Invalid processed status. Must be 'pending', 'successful', 'failed', or 'not-viable'");
  }

  // Validate optional string fields
  if (fullMessage && typeof fullMessage !== "string") {
    return createResponse("error", null, "fullMessage must be a string");
  }

  if (processResponse && typeof processResponse !== "string") {
    return createResponse("error", null, "processResponse must be a string");
  }

  if (offerName && typeof offerName !== "string") {
    return createResponse("error", null, "offerName must be a string");
  }

  if (processedUSSD && typeof processedUSSD !== "string") {
    return createResponse("error", null, "processedUSSD must be a string");
  }

  if (mpesaDate !== undefined && typeof mpesaDate !== "number") {
    return createResponse("error", null, "mpesaDate must be a number (timestamp)");
  }

  try {
    const createdMessage = await ctx.runMutation(api.features.mpesaMessages.createMpesaMessage, {
      userId,
      name,
      amount,
      phoneNumber,
      senderId,
      time,
      transactionId,
      processed: processed || "pending", // Use provided value or default to "pending"
      fullMessage,
      processResponse,
      offerName,
      processedUSSD,
      mpesaDate,
      scheduledRetryAt
    });

    return createResponse("success", {
      message: "Mpesa message created successfully",
      data: createdMessage
    }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to create mpesa message");
  }
});

// HTTP action to get mpesa messages by userId
export const getMpesaMessagesByUserId = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const messages = await ctx.runQuery(api.features.mpesaMessages.getMpesaMessagesByUserId, { userId });
    return createResponse("success", { messages }, null);
  } catch (error: any) {
    console.error("getMpesaMessagesByUserId error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Failed to fetch mpesa messages");
  }
});

export const migrateUserMessageStatsHttp = httpAction(async (ctx, request) => {
  let body: { userId?: string; cursor?: string } = {};
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, cursor } = body;
  const clearFirst = !cursor;

  if (!userId) {
    return createResponse("error", null, "Missing userId in body");
  }

  try {
    const result = await ctx.runMutation(api.features.messageDailyStats.migrateUserMessageStats, {
      userId,
      cursor,
      clearFirst,
    });
    return createResponse("success", result, null);
  } catch (error: any) {
    console.error("migrateUserMessageStats error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Migration failed");
  }
});

export const migrateOnlineBridgeDailyCountsHttp = httpAction(async (ctx, request) => {
  let body: { userId?: string; cursor?: string } = {};
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, cursor } = body;
  const clearFirst = !cursor;

  if (!userId) {
    return createResponse("error", null, "Missing userId in body");
  }

  try {
    const result = await ctx.runMutation(api.features.onlineBridge.migrateOnlineBridgeDailyCounts, {
      userId,
      cursor,
      clearFirst,
    });
    return createResponse("success", result, null);
  } catch (error: any) {
    console.error("migrateOnlineBridgeDailyCounts error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Migration failed");
  }
});

export const getTodayPendingMessagesHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const startTime = Number(url.searchParams.get("startTime"));
  const endTime = Number(url.searchParams.get("endTime"));

  if (!userId || !startTime || !endTime) {
    return createResponse("error", null, "Missing userId, startTime or endTime parameter");
  }

  try {
    const messages = await ctx.runQuery(api.features.mpesaMessages.getTodayPendingMessages, { userId, startTime, endTime });
    return createResponse("success", { messages, count: messages.length }, null);
  } catch (error: any) {
    console.error("getTodayPendingMessages error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Failed to fetch pending messages");
  }
});

export const getMpesaMessageByTransactionIdHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const transactionId = url.searchParams.get("transactionId");

  if (!userId || !transactionId) {
    return createResponse("error", null, "Missing userId or transactionId parameter");
  }

  try {
    const message = await ctx.runQuery(api.features.mpesaMessages.getMpesaMessageByTransactionId, { userId, transactionId });
    return createResponse("success", { message }, null);
  } catch (error: any) {
    console.error("getMpesaMessageByTransactionId error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Failed to fetch message");
  }
});

export const getAutoScheduledMessagesHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const messages = await ctx.runQuery(api.features.mpesaMessages.getAutoScheduledMessages, { userId });
    return createResponse("success", { messages }, null);
  } catch (error: any) {
    console.error("getAutoScheduledMessages error:", error?.message ?? error);
    return createResponse("error", null, error?.message ?? "Failed to fetch auto-scheduled messages");
  }
});

// HTTP action to update mpesa message
export const updateMpesaMessage = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { messageId, name, amount, phoneNumber, senderId, time, processed, fullMessage, processResponse, offerName, processedUSSD, verified, mpesaDate, scheduledRetryAt } = body;

  if (!messageId) {
    return createResponse("error", null, "Missing messageId parameter");
  }

  // Validate processed field if provided
  if (processed && !["pending", "successful", "failed", "not-viable", "disabled", "bridged"].includes(processed)) {
    return createResponse("error", null, "Invalid processed status. Must be 'pending', 'successful', 'failed', 'not-viable', 'disabled', or 'bridged'");
  }

  // Validate optional string fields
  if (fullMessage !== undefined && typeof fullMessage !== "string") {
    return createResponse("error", null, "fullMessage must be a string");
  }

  if (processResponse !== undefined && typeof processResponse !== "string") {
    return createResponse("error", null, "processResponse must be a string");
  }

  if (offerName !== undefined && typeof offerName !== "string") {
    return createResponse("error", null, "offerName must be a string");
  }

  if (processedUSSD !== undefined && typeof processedUSSD !== "string") {
    return createResponse("error", null, "processedUSSD must be a string");
  }

  if (verified !== undefined && typeof verified !== "boolean") {
    return createResponse("error", null, "verified must be a boolean");
  }

  if (mpesaDate !== undefined && typeof mpesaDate !== "number") {
    return createResponse("error", null, "mpesaDate must be a number (timestamp)");
  }

  try {
    const updatedMessage = await ctx.runMutation(api.features.mpesaMessages.updateMpesaMessage, {
      messageId,
      name,
      amount,
      phoneNumber,
      senderId,
      time,
      processed,
      fullMessage,
      processResponse,
      offerName,
      processedUSSD,
      verified,
      mpesaDate,
      scheduledRetryAt
    });

    return createResponse("success", { message: updatedMessage }, null);
  } catch (error: any) {
    console.error("Error updating mpesa message:", error);
    return createResponse("error", null, error.message || "Failed to update mpesa message");
  }
});

// HTTP action to update mpesa message processed status
export const updateMpesaMessageProcessedStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { messageId, processed, processResponse, offerName, processedUSSD, scheduledRetryAt } = body;

  if (!messageId) {
    return createResponse("error", null, "Missing messageId parameter");
  }

  if (!processed || !["pending", "successful", "failed", "not-viable", "disabled", "bridged"].includes(processed)) {
    return createResponse("error", null, "Invalid processed status. Must be 'pending', 'successful', 'failed', 'not-viable', 'disabled', or 'bridged'");
  }

  try {
    const mutationArgs: any = { messageId, processed };

    if (processResponse !== undefined) mutationArgs.processResponse = processResponse;
    if (offerName !== undefined) mutationArgs.offerName = offerName;
    if (processedUSSD !== undefined) mutationArgs.processedUSSD = processedUSSD;
    if (scheduledRetryAt !== undefined) mutationArgs.scheduledRetryAt = scheduledRetryAt;
    
    const updatedMessage = await ctx.runMutation(api.features.mpesaMessages.updateMpesaMessageProcessedStatus, mutationArgs);
    
    return createResponse("success", { message: updatedMessage }, null);
  } catch (error: any) {
    console.error("Error updating mpesa message processed status:", error);
    return createResponse("error", null, error.message || "Failed to update mpesa message processed status");
  }
});

// HTTP action to get subscription price
export const getSubscriptionPrice = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  try {
    // Correct path: features.subscription_price.querySubscriptionPrice
    const price = await ctx.runQuery(api.features.subscription_price.querySubscriptionPrice);
    
    if (!price) {
      return createResponse("error", null, "No subscription price found");
    }
    
    return createResponse("success", { price }, null);
  } catch (error: any) {
    console.error("Error fetching subscription price:", error);
    return createResponse("error", null, error.message || "Failed to fetch subscription price");
  }
});


export const updateSubscription = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.userId || !body.phoneNumber) {
    return createResponse(
      "error",
      null,
      "Missing required fields: userId, phoneNumber"
    );
  }

  // A token-bundle purchase sends tokenBundleId instead of amount/subscriptionEnds — a Normal
  // subscription purchase (unchanged from before Token Subscription existed) still requires both.
  // See project_token_subscription_feature.
  if (!body.tokenBundleId) {
    if (!body.amount || !body.subscriptionEnds) {
      return createResponse(
        "error",
        null,
        "Missing required fields: amount, subscriptionEnds (or tokenBundleId for a token purchase)"
      );
    }
    if (typeof body.subscriptionEnds !== "number") {
      return createResponse("error", null, "subscriptionEnds must be a number (timestamp)");
    }
    if (typeof body.amount !== "string") {
      return createResponse("error", null, "amount must be a string");
    }
  }

  try {
    const { userId, phoneNumber, amount, subscriptionEnds, tokenBundleId } = body;

    // Call the action and GET the response
    const result = await ctx.runAction(api.actions.subscriptions.updateSubscription, {
      userId,
      phoneNumber,
      amount,
      subscriptionEnds,
      tokenBundleId,
    });

    // Check if STK push was successful
    if (result.success) {
      return createResponse(
        "success", 
        { 
          message: result.customerMessage || "STK push sent successfully",
          checkoutRequestID: result.checkoutRequestID,
          merchantRequestID: result.merchantRequestID,
          responseCode: result.responseCode
        }, 
        null
      );
    } else {
      return createResponse(
        "error", 
        null, 
        result.responseDescription || "Failed to initiate STK push"
      );
    }
  } catch (error: any) {
    console.error("Error updating subscription:", error);
    return createResponse("error", null, error.message || "Failed to update subscription");
  }
});

export const getTokenBundles = httpAction(async (ctx, request) => {
  try {
    const bundles = await ctx.runQuery(api.features.tokenBundles.getActiveTokenBundles);
    return createResponse("success", { bundles }, null);
  } catch (error: any) {
    console.error("Error fetching token bundles:", error);
    return createResponse("error", null, error.message || "Failed to fetch token bundles");
  }
});

export const consumeToken = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.userId) {
    return createResponse("error", null, "Missing required field: userId");
  }

  try {
    const result = await ctx.runMutation(api.users.consumeToken, {
      userId: body.userId,
    });

    if (result.status === "success") {
      return createResponse("success", { tokenBalance: result.tokenBalance }, null);
    }
    return createResponse("error", null, result.error || "Failed to consume token");
  } catch (error: any) {
    console.error("Error consuming token:", error);
    return createResponse("error", null, error.message || "Failed to consume token");
  }
});

// ─── Bulk SMS wallet ─────────────────────────────────────────────────────────
// POST body: { userId, phoneNumber, amount } -> sends the M-Pesa PIN prompt.
export const startSmsTopup = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || !body.userId || !body.phoneNumber || typeof body.amount !== "number") {
    return createResponse("error", null, "Missing required fields: userId, phoneNumber, amount (number)");
  }
  try {
    const result = await ctx.runAction(api.actions.smsWallet.startTopup, {
      userId: body.userId,
      phoneNumber: String(body.phoneNumber),
      amount: body.amount,
    });
    if (!result.success) {
      return createResponse("error", null, result.error || "Failed to start top-up");
    }
    return createResponse(
      "success",
      { topupId: result.topupId, checkoutRequestID: result.checkoutRequestID, message: result.message },
      null
    );
  } catch (error: any) {
    console.error("Error starting SMS top-up:", error);
    return createResponse("error", null, error.message || "Failed to start top-up");
  }
});

// GET ?userId=...&topupId=... -> { status, amount, resultDesc, balance }
export const getSmsTopupStatus = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const topupId = url.searchParams.get("topupId");
  if (!userId || !topupId) {
    return createResponse("error", null, "Missing userId or topupId parameter");
  }
  try {
    const status = await ctx.runQuery(internal.features.smsWallet.getTopupStatus, { userId, topupId });
    if (!status) {
      return createResponse("error", null, "Top-up not found");
    }
    return createResponse("success", status, null);
  } catch (error: any) {
    console.error("Error reading SMS top-up status:", error);
    return createResponse("error", null, error.message || "Failed to read top-up status");
  }
});

// GET ?userId=... -> { balance }
export const getSmsWallet = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }
  try {
    const wallet = await ctx.runQuery(internal.features.smsWallet.getWallet, { userId });
    return createResponse("success", wallet, null);
  } catch (error: any) {
    console.error("Error reading SMS wallet:", error);
    return createResponse("error", null, error.message || "Failed to read wallet");
  }
});

// ─── Bulk SMS sending (M-Bingwa built-in route) ──────────────────────────────
// POST body: { userId, requestId, message, phones: string[] } -> charges the wallet and starts sending.
export const sendSmsBatch = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (
    !body ||
    !body.userId ||
    !body.requestId ||
    typeof body.message !== "string" ||
    !Array.isArray(body.phones) ||
    !body.phones.every((p: unknown) => typeof p === "string")
  ) {
    return createResponse("error", null, "Missing required fields: userId, requestId, message, phones (list of text)");
  }
  try {
    const provider = body.provider === "TEXTSMS" || body.provider === "BYTEWAVE" ? body.provider : undefined;
    const result = await ctx.runMutation(internal.features.smsBatches.createBatch, {
      userId: body.userId,
      requestId: String(body.requestId),
      message: body.message,
      phones: body.phones,
      provider,
      source: body.source === "CAMPAIGN" ? ("CAMPAIGN" as const) : undefined,
    });
    if (!result.ok) {
      return createResponse("error", null, result.error);
    }
    return createResponse(
      "success",
      {
        batchId: result.batchId,
        recipients: result.recipients,
        parts: result.parts,
        cost: result.cost,
        balance: result.balance,
        duplicate: result.duplicate,
      },
      null
    );
  } catch (error: any) {
    console.error("Error starting SMS batch:", error);
    return createResponse("error", null, error.message || "Failed to start sending");
  }
});

// GET ?userId=...&batchId=... -> { status, recipients, parts, cost, delivered, failed, refunded, balance }
export const getSmsBatchStatus = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const batchId = url.searchParams.get("batchId");
  if (!userId || !batchId) {
    return createResponse("error", null, "Missing userId or batchId parameter");
  }
  try {
    const status = await ctx.runQuery(internal.features.smsBatches.getBatchStatus, { userId, batchId });
    if (!status) {
      return createResponse("error", null, "Batch not found");
    }
    return createResponse("success", status, null);
  } catch (error: any) {
    console.error("Error reading SMS batch status:", error);
    return createResponse("error", null, error.message || "Failed to read batch status");
  }
});

// ─── Bulk SMS own-keys providers (keys are never returned or logged) ─────────
// POST body: { userId, provider, apiKey, partnerId, senderId } -> tests the keys, saves them encrypted.
export const connectSmsProvider = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (
    !body ||
    !body.userId ||
    (body.provider !== "TEXTSMS" && body.provider !== "BYTEWAVE") ||
    typeof body.apiKey !== "string" ||
    typeof body.senderId !== "string"
  ) {
    return createResponse("error", null, "Missing required fields: userId, provider, apiKey, senderId");
  }
  try {
    const result = await ctx.runAction(api.actions.smsProviders.connectProvider, {
      userId: body.userId,
      provider: body.provider,
      apiKey: body.apiKey,
      partnerId: typeof body.partnerId === "string" ? body.partnerId : undefined,
      senderId: body.senderId,
    });
    if (!result.success) {
      return createResponse("error", null, result.error || "Could not connect");
    }
    return createResponse("success", { maskedKey: result.maskedKey, senderId: result.senderId }, null);
  } catch (error: any) {
    console.error("Error connecting SMS provider:", error?.message);
    return createResponse("error", null, "Could not connect. Try again.");
  }
});

// GET ?userId=... -> { providers: [{ provider, maskedKey, senderId, isActive }] }
export const listSmsProviders = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }
  try {
    const providers = await ctx.runQuery(internal.features.smsProviders.listProviders, { userId });
    return createResponse("success", { providers }, null);
  } catch (error: any) {
    console.error("Error listing SMS providers:", error?.message);
    return createResponse("error", null, "Failed to load providers");
  }
});

// POST body: { userId, provider } -> use this provider for sending
export const useSmsProvider = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || !body.userId || (body.provider !== "TEXTSMS" && body.provider !== "BYTEWAVE")) {
    return createResponse("error", null, "Missing required fields: userId, provider");
  }
  try {
    const result = await ctx.runMutation(internal.features.smsProviders.setActiveProvider, {
      userId: body.userId,
      provider: body.provider,
    });
    if (!result.ok) {
      return createResponse("error", null, result.error);
    }
    return createResponse("success", { ok: true }, null);
  } catch (error: any) {
    console.error("Error selecting SMS provider:", error?.message);
    return createResponse("error", null, "Could not change the provider");
  }
});

// POST body: { userId, provider } -> deletes the saved keys
export const disconnectSmsProvider = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || !body.userId || (body.provider !== "TEXTSMS" && body.provider !== "BYTEWAVE")) {
    return createResponse("error", null, "Missing required fields: userId, provider");
  }
  try {
    await ctx.runMutation(internal.features.smsProviders.deleteProvider, {
      userId: body.userId,
      provider: body.provider,
    });
    return createResponse("success", { ok: true }, null);
  } catch (error: any) {
    console.error("Error disconnecting SMS provider:", error?.message);
    return createResponse("error", null, "Could not disconnect");
  }
});

// GET ?userId=...&limit=50 -> list of recent batches, newest first
export const listSmsBatches = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }
  const limitParam = url.searchParams.get("limit");
  try {
    const batches = await ctx.runQuery(internal.features.smsBatches.listBatches, {
      userId,
      limit: limitParam ? Number(limitParam) : undefined,
    });
    return createResponse("success", { batches }, null);
  } catch (error: any) {
    console.error("Error listing SMS batches:", error);
    return createResponse("error", null, error.message || "Failed to load history");
  }
});

// GET ?userId=...&batchId=... -> one batch with its failure reasons
export const getSmsBatchDetail = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const batchId = url.searchParams.get("batchId");
  if (!userId || !batchId) {
    return createResponse("error", null, "Missing userId or batchId parameter");
  }
  try {
    const detail = await ctx.runQuery(internal.features.smsBatches.getBatchDetail, { userId, batchId });
    if (!detail) {
      return createResponse("error", null, "Batch not found");
    }
    return createResponse("success", detail, null);
  } catch (error: any) {
    console.error("Error reading SMS batch detail:", error);
    return createResponse("error", null, error.message || "Failed to load batch");
  }
});

// POST body: { userId, batchId } -> stops numbers not yet handed over; they are refunded.
export const cancelSmsBatch = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || !body.userId || !body.batchId) {
    return createResponse("error", null, "Missing required fields: userId, batchId");
  }
  try {
    const result = await ctx.runMutation(internal.features.smsBatches.cancelBatch, {
      userId: body.userId,
      batchId: String(body.batchId),
    });
    if (!result.ok) {
      return createResponse("error", null, result.error);
    }
    return createResponse("success", { cancelled: result.cancelled }, null);
  } catch (error: any) {
    console.error("Error cancelling SMS batch:", error);
    return createResponse("error", null, error.message || "Failed to cancel");
  }
});

// POST body: { userId, batchId } -> removes a finished batch from History (wallet records stay).
export const deleteSmsBatch = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || !body.userId || !body.batchId) {
    return createResponse("error", null, "Missing required fields: userId, batchId");
  }
  try {
    const result = await ctx.runMutation(internal.features.smsBatches.deleteBatch, {
      userId: body.userId,
      batchId: String(body.batchId),
    });
    if (!result.ok) {
      return createResponse("error", null, result.error);
    }
    return createResponse("success", { ok: true }, null);
  } catch (error: any) {
    console.error("Error deleting SMS batch:", error);
    return createResponse("error", null, error.message || "Failed to delete");
  }
});

export const getUserSubscription = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const pathParts = url.pathname.split('/');
  
  // Extract userId from URL path: /api/users/{userId}/subscription/
  let userId = null;
  const userIdIndex = pathParts.indexOf('users') + 1;
  if (userIdIndex > 0 && userIdIndex < pathParts.length) {
    userId = pathParts[userIdIndex];
  }
  
  // Fallback: try to get from query parameters
  if (!userId) {
    userId = url.searchParams.get('userId');
  }

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const result = await ctx.runAction(api.actions.subscriptions.getUserSubscriptionStatusAction, {
      userId
    });

    if (result && result.status === "success") {
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    } else {
      return new Response(JSON.stringify(result), {
        status: 200, // Still return 200 OK for application-level errors
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }
  } catch (error) {
    console.error("❌ Exception in getUserSubscription:", error);
    return createResponse("error", null, "Failed to fetch subscription status");
  }
});

// HTTP action to get user subscription by phone number (alternative method)
export const getUserSubscriptionByPhone = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  if (!phoneNumber) {
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  // Validate phone number format
  if (typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    return createResponse("error", null, "Invalid phoneNumber format");
  }

  try {
    const result = await ctx.runAction(api.actions.subscriptions.getUserSubscriptionByPhoneAction, {
      phoneNumber
    });

    if (result && result.status === "success") {
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    } else {
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }
  } catch (error) {
    console.error("❌ Exception in getUserSubscriptionByPhone:", error);
    return createResponse("error", null, "Failed to fetch subscription status by phone");
  }
});

// HTTP action to handle CORS preflight requests for subscription endpoints
export const handleSubscriptionOptions = httpAction(async (ctx, request) => {
  console.log("🌐 CORS OPTIONS request for subscription endpoints");
  
  return new Response(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
    },
  });
});

// HTTP action to create a new scheduled task
export const createScheduledEvent = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only POST is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "POST",
        },
      }
    );
  }

  try {
    const {
      ussdCode,
      userId,
      repeatDays,
      status,
      scheduledTimeStamp,
      repeatDaily,
      messageId,
      localId,
      offerId,
      offerName,
      offerDuration,
      offerPrice,
      offerNum,
      dialingSim,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText,
      source
    } = await request.json();

    const result = await ctx.runMutation(api.features.scheduled_events.createScheduledEvent, {
      ussdCode,
      userId,
      repeatDays,
      status,
      scheduledTimeStamp,
      repeatDaily,
      messageId,
      localId,
      offerId,
      offerName,
      offerDuration,
      offerPrice,
      offerNum,
      dialingSim,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText,
      source
    });

    // Format response to match what Android expects
    return new Response(JSON.stringify({
      status: result.status,
      message: result.message,
      data: result.data ? [result.data] : null  // Wrap in array
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error creating scheduled event:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to create scheduled event",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to get all scheduled events by userId
export const getScheduledEvents = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only GET is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "GET",
        },
      }
    );
  }

  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get("userId");

    if (!userId) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "userId parameter is required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }

    const events = await ctx.runQuery(api.features.scheduled_events.getScheduledEvents, {
      userId,
    });

    return new Response(JSON.stringify({
      status: "success",
      data: events,
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error getting scheduled events:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to get scheduled events",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to get pending scheduled events by userId
export const getPendingScheduledEvents = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only GET is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "GET",
        },
      }
    );
  }

  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get("userId");
    if (!userId) {
      return new Response(JSON.stringify({ status: "error", message: "Missing userId" }), {
        status: 400,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      });
    }

    const events = await ctx.runQuery(api.features.scheduled_events.getPendingScheduledEvents, { userId });

    return new Response(JSON.stringify({
      status: "success",
      data: events,
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error getting pending scheduled events:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to get pending scheduled events",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to get scheduled events by message ID
export const getScheduledEventsByMessageID = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only GET is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "GET",
        },
      }
    );
  }

  try {
    const url = new URL(request.url);
    const messageId = url.searchParams.get("messageId");

    if (!messageId) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "messageId parameter is required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }

    const event = await ctx.runQuery(api.features.scheduled_events.getScheduledEventsByMessageID, {
      messageId,
    });

    return new Response(JSON.stringify({
      status: "success",
      data: event,
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error getting scheduled event by message ID:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to get scheduled event by message ID",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to handle update event status
export const updateEventStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PUT") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only PUT is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "PUT",
        },
      }
    );
  }

  try {
    const { id, status, messageId } = await request.json();

    if (!id || !status) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "id and status are required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }

    await ctx.runMutation(api.features.scheduled_events.updateEventStatus, {
      id,
      status,
      messageId,
    });

    return new Response(JSON.stringify({
      status: "success",
      message: "Event status updated successfully",
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error updating event status:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to update event status",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

export const updateScheduledEvent = httpAction(async (ctx, request) => {
  if (request.method !== "PUT") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only PUT is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "PUT",
        },
      }
    );
  }

  try {
    const { 
      id, 
      status, 
      messageId, 
      userId,
      ussdCode,
      isDynamicUSSD,
      scheduleTime,
      isRepetitive,
      repeatDays,
      offerId,
      offerName,
      offerDuration,
      offerPrice,
      offerNum,
      dialingSim,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText
    } = await request.json();

    if (!id) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "id is required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }

    const result = await ctx.runMutation(api.features.scheduled_events.updateScheduledEvent, {
      id,
      status,
      messageId,
      userId,
      ussdCode,
      isDynamicUSSD,
      scheduleTime,
      isRepetitive,
      repeatDays,
      offerId,
      offerName,
      offerDuration,
      offerPrice,
      offerNum,
      dialingSim,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText
    });

    return new Response(JSON.stringify({
      status: result.status,
      message: result.message,
    }), {
      status: result.status === "success" ? 200 : 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error updating scheduled event:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to update scheduled event",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to check scheduled events
export const checkScheduledEvents = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only GET is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "GET",
        },
      }
    );
  }

  try {
    await ctx.runMutation(api.features.scheduled_events.checkScheduledEvents, {});

    return new Response(JSON.stringify({
      status: "success",
      message: "Scheduled events checked successfully",
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Error checking scheduled events:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to check scheduled events",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP ation to delete a scheduled event
export const deleteScheduledEvent = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Method not allowed. Only DELETE is supported.",
      }),
      {
        status: 405,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Allow": "DELETE",
        },
      }
    );
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    const userId = url.searchParams.get("userId");

    if (!id) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "id parameter is required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }
    if (!userId) {
      return new Response(
        JSON.stringify({
          status: "error",
          message: "userId parameter is required",
        }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        }
      );
    }

    const result = await ctx.runMutation(api.features.scheduled_events.deleteScheduledEvent, {
      id: id as Id<"scheduled_events">,
      userId,
    });

    console.log("Mutation result:", result);

    return new Response(JSON.stringify({
    status: "success",
    message: "Scheduled event deleted successfully",
    data: null,
  }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
  } catch (error) {
    console.error("Error deleting scheduled event:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        message: "Failed to delete scheduled event",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }
});

// HTTP action to create or update user-sender relation
export const createOrUpdateUserSenderRelation = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, senderId, lastUpdateTimeStamp } = body;

  if (!userId || !senderId || lastUpdateTimeStamp === undefined) {
    return createResponse("error", null, "Missing required fields: userId, senderId, lastUpdateTimeStamp");
  }

  if (typeof lastUpdateTimeStamp !== "number") {
    return createResponse("error", null, "lastUpdateTimeStamp must be a number (timestamp)");
  }

  try {
    const relationId = await ctx.runMutation(api.features.userSenderRelations.createOrUpdateUserSenderRelation, {
      userId,
      senderId,
      lastUpdateTimeStamp
    });

    return createResponse("success", { 
      message: "User-sender relation created/updated successfully", 
      relationId 
    }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to create/update user-sender relation");
  }
});

// HTTP action to get user-sender relations by userId
export const getUserSenderRelationsByUserId = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const relations = await ctx.runQuery(api.features.userSenderRelations.getUserSenderRelationsByUserId, { userId });
    return createResponse("success", { relations }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch user-sender relations");
  }
});

// HTTP action to update lastUpdateTimeStamp for a user-sender relation
export const updateLastUpdateTimeStamp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, senderId, lastUpdateTimeStamp } = body;

  if (!userId || !senderId || lastUpdateTimeStamp === undefined) {
    return createResponse("error", null, "Missing required fields: userId, senderId, lastUpdateTimeStamp");
  }

  if (typeof lastUpdateTimeStamp !== "number") {
    return createResponse("error", null, "lastUpdateTimeStamp must be a number (timestamp)");
  }

  try {
    // Use createOrUpdateUserSenderRelation which handles both create and update cases
    const relationId = await ctx.runMutation(api.features.userSenderRelations.createOrUpdateUserSenderRelation, {
      userId,
      senderId,
      lastUpdateTimeStamp
    });

    return createResponse("success", { 
      message: "LastUpdateTimeStamp updated/created successfully", 
      relationId 
    }, null);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message || "Failed to update/create lastUpdateTimeStamp");
  }
});

// HTTP action to delete user-sender relation
export const deleteUserSenderRelation = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, senderId } = body;

  if (!userId || !senderId) {
    return createResponse("error", null, "Missing required fields: userId, senderId");
  }

  try {
    const result = await ctx.runMutation(api.features.userSenderRelations.deleteUserSenderRelation, {
      userId,
      senderId
    });

    return createResponse("success", { message: result.message }, null);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message || "Failed to delete user-sender relation");
  }
});

// HTTP action to delete mpesa message by ID
export const deleteMpesaMessage = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { messageId, userId } = body;

  if (!messageId) {
    return createResponse("error", null, "Missing messageId parameter");
  }
  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    // First check if the message exists
    const message = await ctx.runQuery(api.features.mpesaMessages.getMpesaMessageById, {
      messageId
    });

    if (!message) {
      return createResponse("error", null, "Message not found");
    }

    // Delete the message
    await ctx.runMutation(api.features.mpesaMessages.deleteMpesaMessage, {
      messageId,
      userId
    });

    return createResponse("success", {
      message: "Mpesa message deleted successfully",
      deletedMessageId: messageId
    }, null);
  } catch (error: any) {
    console.error("Error deleting mpesa message:", error);
    return createResponse("error", null, error.message || "Failed to delete mpesa message");
  }
});

// HTTP action to delete all mpesa messages for a specific user
export const deleteAllMpesaMessages = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const result = await ctx.runMutation(api.features.mpesaMessages.deleteAllMpesaMessages, { userId });

    return createResponse("success", {
      message: result.message,
      deletedCount: result.deletedCount,
      userId: result.userId
    }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to delete mpesa messages for user");
  }
});

// HTTP action to run migration for mpesa messages
export const migrateMpesaMessages = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  try {
    const result = await ctx.runMutation(api.features.mpesaMessages.migrateMpesaMessagesAddNewFields);
    
    return createResponse("success", {
      message: result.message,
      totalMessages: result.totalMessages,
      updatedMessages: result.updatedMessages
    }, null);
  } catch (error) {
    console.error("Migration error:", error);
    return createResponse("error", null, "Failed to run migration");
  }
});

// HTTP action to get user by phone number (with normalization to handle any format)
export const getUserByPhoneNormalized = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  console.log("📱 getUserByPhoneNormalized HTTP ACTION called");
  console.log("Request URL:", request.url);
  console.log("Extracted phoneNumber:", phoneNumber);

  if (!phoneNumber) {
    console.log("❌ Missing phoneNumber parameter");
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  // Validate phone number format
  if (typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    console.log("❌ Invalid phoneNumber format");
    return createResponse("error", null, "Invalid phoneNumber format");
  }

  try {
    console.log("📞 Calling ctx.runQuery with phoneNumber:", phoneNumber);

    // Call the Convex query
    const result = await ctx.runQuery(api.users.getUserByPhoneNormalized, {
      phoneNumber
    });

    console.log("=== QUERY RESULT ===");
    console.log("Raw result:", JSON.stringify(result, null, 2));
    console.log("Result status:", result?.status);
    console.log("=== END QUERY RESULT ===");

    if (result && result.status === "success") {
      console.log("✅ Success result:");
      console.log("- userId:", result.userId);
      console.log("- name:", result.name);
      console.log("- phoneNumber:", result.phoneNumber);

      return new Response(JSON.stringify(result), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    } else {
      console.log("❌ Query returned error status or no result");
      console.log("Result message:", result?.message);

      return new Response(JSON.stringify(result), {
        status: 200, // Still return 200 OK for application-level errors
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }
  } catch (error) {
    console.error("❌ Exception in getUserByPhoneNormalized:", error);

    const errorResponse = {
      status: "error",
      message: "Internal server error",
      userId: null,
      name: null,
      email: null,
      phoneNumber: null
    };

    return new Response(JSON.stringify(errorResponse), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      }
    });
  }
});

// HTTP action to delete all mpesa messages for a specific phone number
// This endpoint: 1) Gets userId by phone number, 2) Deletes all mpesa messages for that userId
export const deleteMpesaMessagesByPhoneNumber = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  if (!phoneNumber) {
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  // Validate phone number format
  if (typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    return createResponse("error", null, "Invalid phoneNumber format");
  }

  console.log("🗑️ Deleting mpesa messages by phone number:");
  console.log("  phoneNumber:", phoneNumber);

  try {
    // Step 1: Get user by phone number (with normalization)
    console.log("Step 1: Looking up user by phone number...");
    const userResult = await ctx.runQuery(api.users.getUserByPhoneNormalized, {
      phoneNumber
    });

    if (!userResult || userResult.status !== "success" || !userResult.userId) {
      console.log("❌ User not found for phone number:", phoneNumber);
      return createResponse("error", null, `No user found with phone number: ${phoneNumber}`);
    }

    const userId = userResult.userId;
    console.log("✅ User found:");
    console.log("  userId:", userId);
    console.log("  name:", userResult.name);
    console.log("  phoneNumber:", userResult.phoneNumber);

    // Step 2: Delete all mpesa messages for this userId
    console.log("Step 2: Deleting all mpesa messages for userId:", userId);
    const deleteResult = await ctx.runMutation(api.features.mpesaMessages.deleteAllMpesaMessages, {
      userId
    });

    console.log("✅ Deletion result:");
    console.log("  deletedCount:", deleteResult.deletedCount);
    console.log("  message:", deleteResult.message);

    return createResponse("success", {
      message: `Successfully deleted ${deleteResult.deletedCount} mpesa messages for phone number ${phoneNumber}`,
      deletedCount: deleteResult.deletedCount,
      phoneNumber: phoneNumber,
      userId: userId,
      userName: userResult.name
    }, null);
  } catch (error) {
    console.error("❌ Error deleting mpesa messages:", error);
    return createResponse("error", null, "Failed to delete mpesa messages for phone number");
  }
});

/**
 * Create a new promo code
 * POST /api/promo-codes/create/
 */
export const createPromoCode = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!process.env.ADMIN_SECRET_KEY || body?.secretKey !== process.env.ADMIN_SECRET_KEY) {
    return createResponse("error", null, "Unauthorized");
  }

  const { promoCode, validDays, description, endDate, maxUsages } = body;

  // Validate required fields
  if (!promoCode || typeof promoCode !== "string") {
    return createResponse("error", null, "Missing or invalid promoCode");
  }

  if (!validDays || typeof validDays !== "number") {
    return createResponse("error", null, "Missing or invalid validDays");
  }

  try {
    const result = await ctx.runMutation(internal.features.promo_codes.createPromoCode, {
      promoCode,
      validDays,
      description: description || undefined,
      endDate: endDate || undefined,
      maxUsages: maxUsages || undefined,
    });

    return createResponse("success", result, null);
  } catch (error: any) {
    console.error("Error creating promo code:", error);
    return createResponse("error", null, error.message || "Failed to create promo code");
  }
});

/**
 * Validate promo code
 * GET /api/promo-codes/validate?code={CODE}&userId={USER_ID}
 */
export const validatePromoCode = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const promoCode = url.searchParams.get("code");
  const userId = url.searchParams.get("userId");

  if (!promoCode || !userId) {
    return createResponse("error", null, "Missing promoCode or userId parameter");
  }

  try {
    const result = await ctx.runQuery(api.features.promo_codes.validatePromoCode, {
      promoCode,
      userId,
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  } catch (error: any) {
    console.error("Error validating promo code:", error);
    return createResponse("error", null, error.message || "Failed to validate promo code");
  }
});

/**
 * Get all promo codes
 * GET /api/promo-codes/all
 */
export const getAllPromoCodes = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  try {
    const promoCodes = await ctx.runQuery(api.features.promo_codes.getAllPromoCodes, {});

    return createResponse("success", { promoCodes }, null);
  } catch (error: any) {
    console.error("Error fetching promo codes:", error);
    return createResponse("error", null, error.message || "Failed to fetch promo codes");
  }
});

/**
 * Get promo code by code
 * GET /api/promo-codes/get?code={CODE}
 */
export const getPromoCodeByCode = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const promoCode = url.searchParams.get("code");

  if (!promoCode) {
    return createResponse("error", null, "Missing promo code parameter");
  }

  try {
    const promo = await ctx.runQuery(api.features.promo_codes.getPromoCodeByCode, {
      promoCode: promoCode.toUpperCase(),
    });

    if (!promo) {
      return createResponse("error", null, "Promo code not found");
    }

    return createResponse("success", { promoCode: promo }, null);
  } catch (error: any) {
    console.error("Error fetching promo code:", error);
    return createResponse("error", null, error.message || "Failed to fetch promo code");
  }
});

/**
 * Get promo code usage statistics
 * GET /api/promo-codes/stats?code={CODE} (optional code parameter)
 */
export const getPromoCodeStats = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const promoCode = url.searchParams.get("code");

  try {
    const stats = await ctx.runQuery(api.features.promo_codes.getPromoCodeStats, {
      promoCode: promoCode?.toUpperCase() || undefined,
    });

    return createResponse("success", { stats }, null);
  } catch (error: any) {
    console.error("Error fetching promo stats:", error);
    return createResponse("error", null, error.message || "Failed to fetch stats");
  }
});

/**
 * Create airtime transaction
 * POST /api/airtime-transactions
 */
export const createAirtimeTransaction = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // A token-bundle airtime purchase passes tokenBundleId instead of the three days-subscription
  // fields — a days purchase (the pre-existing, unchanged path) still requires all three exactly
  // as before. See project_token_subscription_feature.
  const requiredFields = body.tokenBundleId
    ? [
        "userId",
        "phoneNumber",
        "recipientNumber",
        "amount",
        "ussdCode",
        "ussdResponse",
        "status",
        "simSlot",
        "tokenBundleId",
      ]
    : [
        "userId",
        "phoneNumber",
        "recipientNumber",
        "amount",
        "ussdCode",
        "ussdResponse",
        "status",
        "subscriptionEnds",
        "subscriptionDays",
        "paidDays",
        "simSlot",
      ];

  for (const field of requiredFields) {
    if (!body[field] && body[field] !== 0) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: `Missing required field: ${field}`
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  try {
    const result = await ctx.runMutation(
      api.features.airtime_transactions.createAirtimeTransaction,
      body
    );

    // If promo code was used and transaction is successful, record it
    if (body.status === "SUCCESS" && body.promoCode) {
      await ctx.runMutation(api.features.promo_codes.recordPromoCodeUsage, {
        userId: body.userId,
        promoCode: body.promoCode,
        subscriptionExtended: body.promoDays || 0,
        subscriptionEnds: body.subscriptionEnds,
      });
    }

    return new Response(
      JSON.stringify({
        status: "success",
        transactionId: result.transactionId,
        message: result.message,
        error: null
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" }
      }
    );
  } catch (error: any) {
    console.error("Error creating airtime transaction:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to create transaction"
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" }
      }
    );
  }
});


/**
 * Get user airtime transactions
 * GET /api/users/{userId}/airtime-transactions
 */
export const getUserAirtimeTransactions = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const pathParts = url.pathname.split("/");

  let userId = null;
  const userIdIndex = pathParts.indexOf("users") + 1;
  if (userIdIndex > 0 && userIdIndex < pathParts.length) {
    userId = pathParts[userIdIndex];
  }

  if (!userId) {
    userId = url.searchParams.get("userId");
  }

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const transactions = await ctx.runQuery(
      api.features.airtime_transactions.getUserAirtimeTransactions,
      { userId }
    );

    return createResponse("success", { transactions }, null);
  } catch (error: any) {
    console.error("Error fetching airtime transactions:", error);
    return createResponse("error", null, error.message || "Failed to fetch transactions");
  }
});

/**
 * CORS preflight handler
 */
export const handleCorsOptions = httpAction(async (ctx, request) => {
  return new Response(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
    },
  });
});

/**
 * CORS preflight handler for promo codes
 */
export const handlePromoCodeOptions = httpAction(async (ctx, request) => {
  return new Response(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
    },
  });
});

/**
 * CORS preflight handler for airtime transactions
 */
export const handleAirtimeTransactionOptions = httpAction(async (ctx, request) => {
  return new Response(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
    },
  });
});


/**
 * Record promo code usage after successful payment
 * POST /api/promo-codes/record-usage/
 * */
export const recordPromoCodeUsage = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, promoCode, subscriptionExtended, subscriptionEnds } = body;

  // Validate required fields
  if (!userId || typeof userId !== "string") {
    return createResponse("error", null, "Missing or invalid userId");
  }

  if (!promoCode || typeof promoCode !== "string") {
    return createResponse("error", null, "Missing or invalid promoCode");
  }

  if (subscriptionExtended === undefined || typeof subscriptionExtended !== "number") {
    return createResponse("error", null, "Missing or invalid subscriptionExtended");
  }

  if (subscriptionEnds === undefined || typeof subscriptionEnds !== "number") {
    return createResponse("error", null, "Missing or invalid subscriptionEnds");
  }

  try {
    const result = await ctx.runMutation(api.features.promo_codes.recordPromoCodeUsage, {
      userId,
      promoCode,
      subscriptionExtended,
      subscriptionEnds,
    });

    return createResponse("success", result, null);
  } catch (error: any) {
    console.error("Error recording promo code usage:", error);
    return createResponse("error", null, error.message || "Failed to record promo code usage");
  }
});


/**
 * Apply promo code standalone (no payment)
 * POST /api/promo-codes/apply-standalone/
 */
export const applyPromoCodeStandalone = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { userId, promoCode } = body;

  if (!userId || !promoCode) {
    return new Response(
      JSON.stringify({ 
        status: "error", 
        error: "Missing required fields: userId, promoCode" 
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(
      api.features.promo_codes.applyPromoCodeStandalone,
      { userId, promoCode }
    );

    return new Response(
      JSON.stringify(result),
      {
        status: result.status === "success" ? 200 : 400,
        headers: { "Content-Type": "application/json" }
      }
    );
  } catch (error: any) {
    console.error("Error applying standalone promo code:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to apply promo code"
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" }
      }
    );
  }
});


/** 
 * Register Device Session
 * POST /api/register-device-session
  */
export const registerDeviceSession = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { phoneNumber, deviceId, deviceModel, userId } = body;

  // Validate required fields
  if (!phoneNumber || !deviceId || !deviceModel || !userId) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: "Missing required fields: phoneNumber, deviceId, deviceModel, userId",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(
      api.users.registerDeviceSession,
      {
        phoneNumber,
        deviceId,
        deviceModel,
        userId,
      }
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error registering device session:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to register device session",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
});

/**
 * HTTP ACTION 2: Validate Device Session
 * POST /api/validate-device-session
 */
export const validateDeviceSession = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { phoneNumber, deviceId } = body;

  // Validate required fields
  if (!phoneNumber || !deviceId) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: "Missing required fields: phoneNumber, deviceId",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(
      api.users.validateDeviceSession,
      {
        phoneNumber,
        deviceId,
      }
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error validating device session:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to validate device session",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
});

// Combined heartbeat + session-validate — one HTTP round trip and one
// mutation invocation instead of two, called by the app's 15s heartbeat loop.
export const updateHeartbeatAndValidateSession = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { phoneNumber, userId, deviceId, batteryLevel } = body;

  if (!phoneNumber || !userId || !deviceId) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: "Missing required fields: phoneNumber, userId, deviceId",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(
      api.users.updateHeartbeatAndValidateSession,
      {
        phoneNumber,
        userId,
        deviceId,
        ...(typeof batteryLevel === "number" ? { batteryLevel } : {}),
      }
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error in updateHeartbeatAndValidateSession:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to update heartbeat and validate session",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
});

/**
 * HTTP ACTION 3: Logout Device
 * POST /api/logout-device
 */
export const logoutDevice = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { phoneNumber, deviceId } = body;

  // Validate required fields
  if (!phoneNumber || !deviceId) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: "Missing required fields: phoneNumber, deviceId",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(api.users.logoutDevice, {
      phoneNumber,
      deviceId,
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error logging out device:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to logout device",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
});

export const clearDeviceSession = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return new Response(
      JSON.stringify({ status: "error", error: "Method not allowed" }),
      { status: 405, headers: { "Content-Type": "application/json" } }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return new Response(
      JSON.stringify({ status: "error", error: "Invalid JSON body" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { phoneNumber } = body;

  // Validate required fields
  if (!phoneNumber) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: "Missing required field: phoneNumber",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(api.users.clearDeviceSession, {
      phoneNumber,
    });

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error clearing device session:", error);
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message || "Failed to clear device session",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
});




// ============= BRIDGE OFFERS HTTP ACTIONS =============

export const createBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, name, type, price } = body;

  if (!userId || !phoneNumber || !name || !type || price === undefined) {
    return createResponse("error", null, "Missing required fields");
  }

  const validTypes = ["Data", "SMS", "Minutes"];
  if (!validTypes.includes(type)) {
    return createResponse("error", null, "Invalid offer type");
  }

  if (typeof price !== "number" || price <= 0) {
    return createResponse("error", null, "Invalid price");
  }

  try {
    const offerId = await ctx.runMutation(api.features.bridge.createBridgeOffer, {
      userId,
      phoneNumber,
      name,
      type,
      price
    });

    return createResponse("success", { offerId }, "Offer created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getBridgeOffers = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const offers = await ctx.runQuery(api.features.bridge.getBridgeOffers, { userId });
    return createResponse("success", { offers }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { offerId, userId, name, type, price } = body;

  if (!offerId || !userId) {
    return createResponse("error", null, "Missing offerId or userId");
  }

  try {
    await ctx.runMutation(api.features.bridge.updateBridgeOffer, {
      offerId: offerId as Id<"bridgeOffers">,
      userId,
      name,
      type,
      price
    });

    return createResponse("success", null, "Offer updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { offerId, userId } = body;

  if (!offerId || !userId) {
    return createResponse("error", null, "Missing offerId or userId");
  }

  try {
    await ctx.runMutation(api.features.bridge.deleteBridgeOffer, {
      offerId: offerId as Id<"bridgeOffers">,
      userId
    });

    return createResponse("success", null, "Offer deleted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

// ============= BRIDGE DEVICES HTTP ACTIONS =============

export const createBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, deviceName, devicePhoneNumber, selectedOfferIds } = body;

  if (!userId || !phoneNumber || !deviceName || !devicePhoneNumber || !selectedOfferIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const deviceId = await ctx.runMutation(api.features.bridge.createBridgeDevice, {
      userId,
      phoneNumber,
      deviceName,
      devicePhoneNumber,
      selectedOfferIds
    });

    return createResponse("success", { deviceId }, "Device created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getBridgeDevices = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const devices = await ctx.runQuery(api.features.bridge.getBridgeDevices, { userId });
    return createResponse("success", { devices }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId, deviceName, devicePhoneNumber, selectedOfferIds } = body;

  if (!deviceId || !userId) {
    return createResponse("error", null, "Missing deviceId or userId");
  }

  try {
    await ctx.runMutation(api.features.bridge.updateBridgeDevice, {
      deviceId: deviceId as Id<"bridgeDevices">,
      userId,
      deviceName,
      devicePhoneNumber,
      selectedOfferIds
    });

    return createResponse("success", null, "Device updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateDeviceOffers = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId, selectedOfferIds } = body;

  if (!deviceId || !userId || !selectedOfferIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    await ctx.runMutation(api.features.bridge.updateDeviceOffers, {
      deviceId: deviceId as Id<"bridgeDevices">,
      userId,
      selectedOfferIds
    });

    return createResponse("success", null, "Device offers updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId } = body;

  if (!deviceId || !userId) {
    return createResponse("error", null, "Missing deviceId or userId");
  }

  try {
    await ctx.runMutation(api.features.bridge.deleteBridgeDevice, {
      deviceId: deviceId as Id<"bridgeDevices">,
      userId
    });

    return createResponse("success", null, "Device deleted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

// ============= BRIDGE WHITELIST HTTP ACTIONS =============

export const addToWhitelist = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, whitelistedNumber } = body;

  if (!userId || !phoneNumber || !whitelistedNumber) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const id = await ctx.runMutation(api.features.bridge.addToWhitelist, {
      userId,
      phoneNumber,
      whitelistedNumber
    });

    return createResponse("success", { id }, "Number whitelisted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getWhitelist = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  if (!phoneNumber) {
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  try {
    const whitelist = await ctx.runQuery(api.features.bridge.getWhitelist, { phoneNumber });
    return createResponse("success", { whitelist }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const isWhitelisted = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const receiverPhone = url.searchParams.get("receiver");
  const senderPhone = url.searchParams.get("sender");

  if (!receiverPhone || !senderPhone) {
    return createResponse("error", null, "Missing receiver or sender parameter");
  }

  try {
    const isWhitelisted = await ctx.runQuery(api.features.bridge.isWhitelisted, {
      receiverPhone,
      senderPhone
    });

    return createResponse("success", { isWhitelisted }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const removeFromWhitelist = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { phoneNumber, whitelistedNumber } = body;

  if (!phoneNumber || !whitelistedNumber) {
    return createResponse("error", null, "Missing phoneNumber or whitelistedNumber");
  }

  try {
    await ctx.runMutation(api.features.bridge.removeFromWhitelist, {
      phoneNumber,
      whitelistedNumber
    });

    return createResponse("success", null, "Number removed from whitelist");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

// ============= BRIDGE TRANSACTIONS HTTP ACTIONS =============

export const createBridgeTransaction = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { id, userId, phoneNumber, deviceId, offerId, status, smsContent } = body; 

  if (!id || !userId || !phoneNumber || !deviceId || !offerId || !status) {  
    return createResponse("error", null, "Missing required fields");
  }

  const validStatuses = ["Success", "Failed", "Pending"];
  if (!validStatuses.includes(status)) {
    return createResponse("error", null, "Invalid status");
  }

  try {
    const transactionId = await ctx.runMutation(api.features.bridge.createBridgeTransaction, {
      id,  
      userId,
      phoneNumber,
      deviceId,
      offerId,
      status,
      smsContent
    });

    return createResponse("success", { transactionId }, "Transaction created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getBridgeTransactions = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const deviceId = url.searchParams.get("deviceId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const transactions = await ctx.runQuery(api.features.bridge.getBridgeTransactions, {
      userId,
      deviceId: deviceId || undefined
    });

    return createResponse("success", { transactions }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateTransactionStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { transactionId, status } = body;

  if (!transactionId || !status) {
    return createResponse("error", null, "Missing transactionId or status");
  }

  const validStatuses = ["Success", "Failed", "Pending"];
  if (!validStatuses.includes(status)) {
    return createResponse("error", null, "Invalid status");
  }

  try {
    await ctx.runMutation(api.features.bridge.updateTransactionStatus, {
      transactionId: transactionId as Id<"bridgeTransactions">,
      status
    });

    return createResponse("success", null, "Transaction status updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getTransactionStatusCounts = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const counts = await ctx.runQuery(api.features.bridge.getTransactionStatusCounts, { userId });
    return createResponse("success", { counts }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});



export const deleteBridgeTransaction = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { transactionId, userId } = body;

  if (!transactionId || !userId) {
    return createResponse("error", null, "Missing transactionId or userId");
  }

  try {
    await ctx.runMutation(api.features.bridge.deleteBridgeTransaction, {
      transactionId: transactionId as Id<"bridgeTransactions">,
      userId
    });

    return createResponse("success", null, "Transaction deleted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteAllTransactionsForDevice = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId } = body;

  if (!deviceId || !userId) {
    return createResponse("error", null, "Missing deviceId or userId");
  }

  try {
    const result = await ctx.runMutation(api.features.bridge.deleteAllTransactionsForDevice, {
      deviceId,
      userId
    });

    return createResponse("success", { deletedCount: result.deletedCount }, `Deleted ${result.deletedCount} transactions successfully`);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});


// ============= ONLINE offers HTTP ACTIONS =============

export const createOnlineBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, name, type, price } = body;

  if (!userId || !phoneNumber || !name || !type || price === undefined) {
    return createResponse("error", null, "Missing required fields");
  }

  const validTypes = ["Data", "SMS", "Minutes"];
  if (!validTypes.includes(type)) {
    return createResponse("error", null, "Invalid offer type");
  }

  if (typeof price !== "number" || price <= 0) {
    return createResponse("error", null, "Invalid price");
  }

  try {
    const offerId = await ctx.runMutation(api.features.onlineBridge.createOnlineBridgeOffer, {
      userId,
      phoneNumber,
      name,
      type,
      price
    });

    return createResponse("success", { offerId }, "Offer created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getOnlineBridgeOffers = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const offers = await ctx.runQuery(api.features.onlineBridge.getOnlineBridgeOffers, { userId });
    return createResponse("success", { offers }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateOnlineBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { offerId, userId, name, type, price } = body;

  if (!offerId || !userId) {
    return createResponse("error", null, "Missing offerId or userId");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.updateOnlineBridgeOffer, {
      offerId: offerId as Id<"onlineBridgeOffers">,
      userId,
      name,
      type,
      price
    });

    return createResponse("success", null, "Offer updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteOnlineBridgeOffer = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  // Read from query parameters, NOT body
  const url = new URL(request.url);
  const offerId = url.searchParams.get("offerId");
  const userId = url.searchParams.get("userId");

  console.log("DELETE OFFER REQUEST - offerId:", offerId);
  console.log("DELETE OFFER REQUEST - userId:", userId);

  if (!offerId || !userId) {
    return createResponse("error", null, "Missing offerId or userId");
  }

  try {
    // Cast the string offerId to Id type
    await ctx.runMutation(api.features.onlineBridge.deleteOnlineBridgeOffer, {
      offerId: offerId as Id<"onlineBridgeOffers">,
      userId
    });

    console.log("OFFER DELETE SUCCESSFUL");
    return createResponse("success", null, "Offer deleted successfully");
  } catch (error: any) {
    console.log("OFFER DELETE FAILED:", error.message);
    return createResponse("error", null, error.message);
  }
});
// ============= ONLINE BRIDGE DEVICES HTTP ACTIONS =============

export const createOnlineBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, deviceName, devicePhoneNumber, selectedOfferIds } = body;

  if (!userId || !phoneNumber || !deviceName || !devicePhoneNumber || !selectedOfferIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const deviceId = await ctx.runMutation(api.features.onlineBridge.createOnlineBridgeDevice, {
      userId,
      phoneNumber,
      deviceName,
      devicePhoneNumber,
      selectedOfferIds
    });

    return createResponse("success", { deviceId }, "Device created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getOnlineBridgeDevices = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const devices = await ctx.runQuery(api.features.onlineBridge.getOnlineBridgeDevices, { userId });
    return createResponse("success", { devices }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateOnlineBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId, deviceName, devicePhoneNumber, selectedOfferIds } = body;

  if (!deviceId || !userId) {
    return createResponse("error", null, "Missing deviceId or userId");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.updateOnlineBridgeDevice, {
      deviceId: deviceId as Id<"onlineBridgeDevices">,
      userId,
      deviceName,
      devicePhoneNumber,
      selectedOfferIds
    });

    return createResponse("success", null, "Device updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateOnlineDeviceOffers = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { deviceId, userId, selectedOfferIds } = body;

  if (!deviceId || !userId || !selectedOfferIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.updateOnlineDeviceOffers, {
      deviceId: deviceId as Id<"onlineBridgeDevices">,
      userId,
      selectedOfferIds
    });

    return createResponse("success", null, "Device offers updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteOnlineBridgeDevice = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  // Read from query parameters, NOT body
  const url = new URL(request.url);
  const deviceId = url.searchParams.get("deviceId");
  const userId = url.searchParams.get("userId");

  console.log("DELETE DEVICE REQUEST - deviceId:", deviceId);
  console.log("DELETE DEVICE REQUEST - userId:", userId);

  if (!deviceId || !userId) {
    return createResponse("error", null, "Missing deviceId or userId");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.deleteOnlineBridgeDevice, {
      deviceId: deviceId as Id<"onlineBridgeDevices">,
      userId
    });

    console.log("DEVICE DELETE SUCCESSFUL");
    return createResponse("success", null, "Device deleted successfully");
  } catch (error: any) {
    console.log("DEVICE DELETE FAILED:", error.message);
    return createResponse("error", null, error.message);
  }
});

// ============= ONLINE BRIDGE TIME CONFIG HTTP ACTIONS =============

export const createOnlineBridgeTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const {
    userId, price, isEnabled, variantAOfferId, variantAStartTime, variantAEndTime,
    variantBOfferId, variantBStartTime, variantBEndTime, deviceIds
  } = body;

  if (!userId || price === undefined || isEnabled === undefined || !variantAOfferId ||
      !variantAStartTime || !variantAEndTime || !deviceIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const configId = await ctx.runMutation(api.features.onlineBridge.createOnlineBridgeTimeConfig, {
      userId,
      price,
      isEnabled,
      variantAOfferId,
      variantAStartTime,
      variantAEndTime,
      variantBOfferId: variantBOfferId ?? undefined,
      variantBStartTime: variantBStartTime ?? "",
      variantBEndTime: variantBEndTime ?? "",
      deviceIds
    });

    return createResponse("success", { configId }, "Time Config created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getOnlineBridgeTimeConfigs = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const configs = await ctx.runQuery(api.features.onlineBridge.getOnlineBridgeTimeConfigs, { userId });
    return createResponse("success", { configs }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateOnlineBridgeTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const {
    configId, userId, price, isEnabled, variantAOfferId, variantAStartTime, variantAEndTime,
    variantBOfferId, variantBStartTime, variantBEndTime, deviceIds
  } = body;

  if (!configId || !userId || price === undefined || isEnabled === undefined || !variantAOfferId ||
      !variantAStartTime || !variantAEndTime || !deviceIds) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.updateOnlineBridgeTimeConfig, {
      configId: configId as Id<"onlineBridgeTimeConfigs">,
      userId,
      price,
      isEnabled,
      variantAOfferId,
      variantAStartTime,
      variantAEndTime,
      variantBOfferId: variantBOfferId ?? undefined,
      variantBStartTime: variantBStartTime ?? "",
      variantBEndTime: variantBEndTime ?? "",
      deviceIds
    });

    return createResponse("success", null, "Time Config updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteOnlineBridgeTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const configId = url.searchParams.get("configId");
  const userId = url.searchParams.get("userId");

  if (!configId || !userId) {
    return createResponse("error", null, "Missing configId or userId");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.deleteOnlineBridgeTimeConfig, {
      configId: configId as Id<"onlineBridgeTimeConfigs">,
      userId
    });

    return createResponse("success", null, "Time Config deleted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

// ============= ONLINE BRIDGE WHITELIST HTTP ACTIONS =============

export const addToOnlineWhitelist = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber, whitelistedNumber } = body;

  if (!userId || !phoneNumber || !whitelistedNumber) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const id = await ctx.runMutation(api.features.onlineBridge.addToOnlineWhitelist, {
      userId,
      phoneNumber,
      whitelistedNumber
    });

    return createResponse("success", { id }, "Number whitelisted successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getOnlineWhitelist = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  if (!phoneNumber) {
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  try {
    const whitelist = await ctx.runQuery(api.features.onlineBridge.getOnlineWhitelist, { phoneNumber });
    return createResponse("success", { whitelist }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const isOnlineWhitelisted = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const receiverPhone = url.searchParams.get("receiver");
  const senderPhone = url.searchParams.get("sender");

  if (!receiverPhone || !senderPhone) {
    return createResponse("error", null, "Missing receiver or sender parameter");
  }

  try {
    const isWhitelisted = await ctx.runQuery(api.features.onlineBridge.isOnlineWhitelisted, {
      receiverPhone,
      senderPhone
    });

    return createResponse("success", { isWhitelisted }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const removeFromOnlineWhitelist = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  // Read from query parameters, NOT body
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");
  const whitelistedNumber = url.searchParams.get("whitelistedNumber");

  console.log("DELETE REQUEST - phoneNumber:", phoneNumber);
  console.log("DELETE REQUEST - whitelistedNumber:", whitelistedNumber);

  if (!phoneNumber || !whitelistedNumber) {
    return createResponse("error", null, "Missing phoneNumber or whitelistedNumber");
  }

  try {
    await ctx.runMutation(api.features.onlineBridge.removeFromOnlineWhitelist, {
      phoneNumber,
      whitelistedNumber
    });

    console.log("DELETE SUCCESSFUL");
    return createResponse("success", null, "Number removed from whitelist");
  } catch (error: any) {
    console.log("DELETE FAILED:", error.message);
    return createResponse("error", null, error.message);
  }
});

// ============================================
// TOTAL COMMISSION HTTP HANDLERS
// ============================================

// Helper to normalize commission data with default totalAirtimeUsed
const normalizeCommission = <T extends { totalAirtimeUsed?: number }>(commission: T | null) => {
  if (!commission) return null;
  return {
    ...commission,
    totalAirtimeUsed: commission.totalAirtimeUsed ?? 0,
  };
};

const normalizeCommissions = <T extends { totalAirtimeUsed?: number }>(commissions: T[]) => {
  return commissions.map(c => ({
    ...c,
    totalAirtimeUsed: c.totalAirtimeUsed ?? 0,
  }));
};

/**
 * HTTP handler to get total commission by userId and day
 * GET /api/total-commission/
 * Query params: userId, day
 */
export const getTotalCommission = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const dayParam = url.searchParams.get("day");

  if (!userId || !dayParam) {
    return createResponse("error", null, "Missing userId or day parameter");
  }

  try {
    const day = parseInt(dayParam);
    const commission = await ctx.runQuery(
      api.features.totalCommission.getByUserAndDay,
      { userId, day }
    );

    return createResponse("success", { commission: normalizeCommission(commission) });
  } catch (error: any) {
    console.error("Error fetching total commission:", error);
    return createResponse(
      "error",
      null,
      `Failed to fetch total commission: ${error.message}`
    );
  }
});

/**
 * HTTP handler to get all commissions for a user
 * GET /api/total-commission/user/
 * Query params: userId
 */
export const getTotalCommissionByUser = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const commissions = await ctx.runQuery(
      api.features.totalCommission.getByUserId,
      { userId }
    );

    return createResponse("success", { commissions: normalizeCommissions(commissions) });
  } catch (error: any) {
    console.error("Error fetching user commissions:", error);
    return createResponse(
      "error",
      null,
      `Failed to fetch user commissions: ${error.message}`
    );
  }
});

/**
 * HTTP handler to get commissions for a user within a date range
 * GET /api/total-commission/user/range/
 * Query params: userId, startDay, endDay
 */
export const getTotalCommissionByUserRange = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const startDayParam = url.searchParams.get("startDay");
  const endDayParam = url.searchParams.get("endDay");

  if (!userId || !startDayParam || !endDayParam) {
    return createResponse("error", null, "Missing required parameters: userId, startDay, endDay");
  }

  try {
    const startDay = parseInt(startDayParam);
    const endDay = parseInt(endDayParam);

    if (isNaN(startDay) || isNaN(endDay)) {
      return createResponse("error", null, "Invalid date parameters: startDay and endDay must be valid numbers");
    }

    if (startDay > endDay) {
      return createResponse("error", null, "Invalid date range: startDay must be less than or equal to endDay");
    }

    const commissions = await ctx.runQuery(
      api.features.totalCommission.getByUserIdAndDateRange,
      { userId, startDay, endDay }
    );

    const normalizedCommissions = normalizeCommissions(commissions);
    return createResponse("success", {
      commissions: normalizedCommissions,
      count: normalizedCommissions.length,
      startDay,
      endDay
    });
  } catch (error: any) {
    console.error("Error fetching user commissions by range:", error);
    return createResponse(
      "error",
      null,
      `Failed to fetch user commissions by range: ${error.message}`
    );
  }
});

/**
 * HTTP handler to get all commissions for a specific day
 * GET /api/total-commission/day/
 * Query params: day
 */
export const getTotalCommissionByDay = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const dayParam = url.searchParams.get("day");

  if (!dayParam) {
    return createResponse("error", null, "Missing day parameter");
  }

  try {
    const day = parseInt(dayParam);
    const commissions = await ctx.runQuery(
      api.features.totalCommission.getByDay,
      { day }
    );

    return createResponse("success", { commissions: normalizeCommissions(commissions) });
  } catch (error: any) {
    console.error("Error fetching day commissions:", error);
    return createResponse(
      "error",
      null,
      `Failed to fetch day commissions: ${error.message}`
    );
  }
});

/**
 * HTTP handler to create or update total commission
 * POST /api/total-commission/upsert/
 * Body: { userId, day, totalCommissionAmount, totalAirtimeUsed }
 */
export const upsertTotalCommission = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, day, totalCommissionAmount, totalAirtimeUsed } = body;

  if (!userId || day === undefined || totalCommissionAmount === undefined || totalAirtimeUsed === undefined) {
    return createResponse(
      "error",
      null,
      "Missing required fields: userId, day, totalCommissionAmount, totalAirtimeUsed"
    );
  }

  try {
    const result = await ctx.runMutation(
      api.features.totalCommission.upsertTotalCommission,
      {
        userId,
        day: parseInt(day),
        totalCommissionAmount: parseFloat(totalCommissionAmount),
        totalAirtimeUsed: parseFloat(totalAirtimeUsed),
      }
    );

    return createResponse("success", result);
  } catch (error: any) {
    console.error("Error upserting total commission:", error);
    return createResponse(
      "error",
      null,
      `Failed to upsert total commission: ${error.message}`
    );
  }
});

/**
 * HTTP handler to increment total commission
 * POST /api/total-commission/increment/
 * Body: { userId, day, commissionAmount, airtimeAmount }
 */
export const incrementTotalCommission = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, day, commissionAmount, airtimeAmount } = body;

  if (!userId || day === undefined || commissionAmount === undefined || airtimeAmount === undefined) {
    return createResponse(
      "error",
      null,
      "Missing required fields: userId, day, commissionAmount, airtimeAmount"
    );
  }

  try {
    const result = await ctx.runMutation(
      api.features.totalCommission.incrementTotalCommission,
      {
        userId,
        day: parseInt(day),
        commissionAmount: parseFloat(commissionAmount),
        airtimeAmount: parseFloat(airtimeAmount),
      }
    );

    return createResponse("success", result);
  } catch (error: any) {
    console.error("Error incrementing total commission:", error);
    return createResponse(
      "error",
      null,
      `Failed to increment total commission: ${error.message}`
    );
  }
});

/**
 * HTTP handler to delete a commission record
 * DELETE /api/total-commission/delete/
 * Body: { userId, day }
 */
export const deleteTotalCommission = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, day } = body;

  if (!userId || day === undefined) {
    return createResponse(
      "error",
      null,
      "Missing required fields: userId, day"
    );
  }

  try {
    const result = await ctx.runMutation(
      api.features.totalCommission.deleteTotalCommission,
      {
        userId,
        day: parseInt(day),
      }
    );

    return createResponse("success", result);
  } catch (error: any) {
    console.error("Error deleting total commission:", error);
    return createResponse(
      "error",
      null,
      `Failed to delete total commission: ${error.message}`
    );
  }
});

/**
 * POST /api/online-bridge/transactions/create/
 * Create a new Online Bridge transaction
 */
export const createOnlineBridgeTransaction = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      
      const {
        userId,
        senderPhoneNumber,
        receiverPhoneNumber,
        deviceId,
        offerId,
        amount,
        smsContent,
        ussdCode,
        status,
        source,
      } = body;

      // Validate required fields
      if (
        !userId ||
        !senderPhoneNumber ||
        !receiverPhoneNumber ||
        !deviceId ||
        !offerId ||
        amount === undefined ||
        !smsContent ||
        !status
      ) {
        return new Response(
          JSON.stringify({ error: "Missing required fields" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const transactionId = await ctx.runMutation(
        api.features.onlineBridge.createOnlineBridgeTransaction,
        {
          userId,
          senderPhoneNumber,
          receiverPhoneNumber,
          deviceId,
          offerId,
          amount: parseFloat(amount),
          smsContent,
          ussdCode,
          status,
          source,
        }
      );

      const transaction = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionById,
        { transactionId }
      );

      return new Response(JSON.stringify(transaction), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("createOnlineBridgeTransactionHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * GET /api/online-bridge/transactions/
 * Get all Online Bridge transactions for a user
 */
export const getOnlineBridgeTransactions = httpAction(
  async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const userId = url.searchParams.get("userId");

      if (!userId) {
        return new Response(JSON.stringify({ error: "Missing userId" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const transactions = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactions,
        { userId }
      );

      return new Response(JSON.stringify({ transactions }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getOnlineBridgeTransactionsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * GET /api/online-bridge/transactions/by-device/?deviceId=X
 * Get Online Bridge transactions for one device (bounded — uses the by_device index, never scans
 * a user's whole history). See getOnlineBridgeTransactions above for the unbounded, full-account
 * version this exists to avoid on the frequent per-device fetch paths.
 */
export const getOnlineBridgeTransactionsByDevice = httpAction(
  async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const deviceId = url.searchParams.get("deviceId");

      if (!deviceId) {
        return new Response(JSON.stringify({ error: "Missing deviceId" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const transactions = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionsByDevice,
        { deviceId }
      );

      return new Response(JSON.stringify({ transactions }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getOnlineBridgeTransactionsByDeviceHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * POST /api/online-bridge/transactions/by-ids/   body: { ids: string[] }
 * Returns the current state of just the given transactions (bounded fetch — no full-history scan).
 */
export const getOnlineBridgeTransactionsByIds = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { ids } = body;

      if (!ids || !Array.isArray(ids)) {
        return new Response(
          JSON.stringify({ error: "Missing or invalid ids array" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const transactions = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionsByIds,
        { ids }
      );

      return new Response(JSON.stringify({ transactions }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getOnlineBridgeTransactionsByIdsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * POST /api/online-bridge/transactions/by-sms/   body: { userId: string, smsContents: string[] }
 * Match a sender's orphaned local rows to their real server copies by M-Pesa message text
 * (bounded — indexed by userId+smsContent, no full-history scan).
 */
export const getOnlineBridgeTransactionsBySmsContents = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { userId, smsContents } = body;

      if (!userId || !smsContents || !Array.isArray(smsContents)) {
        return new Response(
          JSON.stringify({ error: "Missing or invalid userId/smsContents" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const transactions = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionsBySmsContents,
        { userId, smsContents }
      );

      return new Response(JSON.stringify({ transactions }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getOnlineBridgeTransactionsBySmsContentsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * GET /api/online-bridge/transactions/pending/
 * Get pending Online Bridge transactions for a receiver
 */
export const getPendingOnlineBridgeTransactions = httpAction(
  async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const receiverPhoneNumber = url.searchParams.get("receiverPhoneNumber");

      if (!receiverPhoneNumber) {
        return new Response(
          JSON.stringify({ error: "Missing receiverPhoneNumber" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      const transactions = await ctx.runQuery(
        api.features.onlineBridge.getPendingOnlineBridgeTransactions,
        { receiverPhoneNumber }
      );

      return new Response(JSON.stringify({ transactions }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getPendingOnlineBridgeTransactionsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * PATCH /api/online-bridge/transactions/update-status/
 * Update Online Bridge transaction status
 */
export const updateOnlineBridgeTransactionStatus = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { transactionId, status, result, ussdCode, executedAt } = body;

      if (!transactionId || !status) {
        return new Response(
          JSON.stringify({ error: "Missing transactionId or status" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      await ctx.runMutation(
        api.features.onlineBridge.updateOnlineBridgeTransactionStatus,
        {
          transactionId: transactionId as Id<"onlineBridgeTransactions">,
          status,
          result,
          ussdCode,
          executedAt: executedAt ? parseFloat(executedAt) : undefined,
        }
      );

      const transaction = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionById,
        { transactionId: transactionId as Id<"onlineBridgeTransactions"> }
      );

      return new Response(JSON.stringify(transaction), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("updateOnlineBridgeTransactionStatusHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * DELETE /api/online-bridge/transactions/delete/
 * Delete Online Bridge transaction — hard delete, actually removes the row.
 */
export const deleteOnlineBridgeTransaction = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { transactionId, userId } = body;

      if (!transactionId) {
        return new Response(
          JSON.stringify({ error: "Missing transactionId" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }
      if (!userId) {
        return new Response(
          JSON.stringify({ error: "Missing userId" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      await ctx.runMutation(
        api.features.onlineBridge.deleteOnlineBridgeTransaction,
        { transactionId: transactionId as Id<"onlineBridgeTransactions">, userId }
      );

      return new Response(
        JSON.stringify({ message: "Transaction deleted successfully" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    } catch (error: any) {
      console.error("deleteOnlineBridgeTransactionHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * GET /api/online-bridge/transactions/stats/
 * Get Online Bridge transaction status counts
 */
export const getOnlineBridgeTransactionStats = httpAction(
  async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const userId = url.searchParams.get("userId");
      const sinceParam = url.searchParams.get("since");
      const since = sinceParam ? Number(sinceParam) : undefined;

      if (!userId) {
        return new Response(JSON.stringify({ error: "Missing userId" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const stats = await ctx.runQuery(
        api.features.onlineBridge.getOnlineBridgeTransactionStatusCounts,
        since && !Number.isNaN(since) ? { userId, since } : { userId }
      );

      return new Response(JSON.stringify(stats), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("getOnlineBridgeTransactionStatsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

// One-time cleanup: soft-delete transactions stranded in "Executing" for > 5 min (or ?olderThanMs).
// GET/POST with ?userId=... (required). Only touches status === "Executing".
export const cleanupStaleExecutingTransactions = httpAction(
  async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const userId = url.searchParams.get("userId");
      const olderThanParam = url.searchParams.get("olderThanMs");
      const olderThanMs = olderThanParam ? Number(olderThanParam) : undefined;

      if (!userId) {
        return new Response(JSON.stringify({ error: "Missing userId" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }

      const result = await ctx.runMutation(
        api.features.onlineBridge.cleanupStaleExecutingTransactions,
        olderThanMs && !Number.isNaN(olderThanMs)
          ? { userId, olderThanMs }
          : { userId }
      );

      return new Response(JSON.stringify({ status: "success", ...result }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (error: any) {
      console.error("cleanupStaleExecutingTransactions error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

export const updateServiceStatus = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { phoneNumber, isServiceRunning } = body;

  if (!phoneNumber || typeof isServiceRunning !== "boolean") {
    return createResponse("error", null, "Missing phoneNumber or isServiceRunning");
  }

  try {
    await ctx.runMutation(api.features.serviceStatus.updateServiceStatus, {
      phoneNumber,
      isServiceRunning,
    });

    return createResponse("success", null, "Service status updated successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getServiceStatus = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");

  if (!phoneNumber) {
    return createResponse("error", null, "Missing phoneNumber parameter");
  }

  try {
    const status = await ctx.runQuery(api.features.serviceStatus.getServiceStatus, {
      phoneNumber,
    });

    return createResponse("success", status, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getMultipleServiceStatuses = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { phoneNumbers } = body;

  if (!phoneNumbers || !Array.isArray(phoneNumbers)) {
    return createResponse("error", null, "Missing or invalid phoneNumbers array");
  }

  try {
    const statuses = await ctx.runQuery(api.features.serviceStatus.getMultipleServiceStatuses, {
      phoneNumbers,
    });

    return createResponse("success", { statuses }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});


export const updateDeviceHeartbeat = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { phoneNumber, userId, batteryLevel } = body;

    if (!phoneNumber || !userId) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing phoneNumber or userId",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runMutation(api.features.serviceStatus.updateDeviceHeartbeat, {
      phoneNumber,
      userId,
      ...(typeof batteryLevel === "number" ? { batteryLevel } : {}),
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: { id: result },
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const getBatchDeviceOnlineStatus = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { phoneNumbers } = body;

    if (!phoneNumbers || !Array.isArray(phoneNumbers)) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing or invalid phoneNumbers array",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runQuery(api.features.serviceStatus.getBatchDeviceOnlineStatus, {
      phoneNumbers,
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: result,
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});


export const setDeviceHeartbeatTestHandler = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { phoneNumber, userId, timestampOffset } = body;

    if (!phoneNumber || !userId || timestampOffset === undefined) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing phoneNumber, userId, or timestampOffset",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runMutation(api.features.serviceStatus.setDeviceHeartbeatManually, {
      phoneNumber,
      userId,
      timestampOffset,
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: result,
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const updateOnlineServiceStatus = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { phoneNumber, userId, isServiceRunning } = body;

    if (!phoneNumber || !userId || typeof isServiceRunning !== "boolean") {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing phoneNumber, userId, or isServiceRunning",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runMutation(api.features.serviceStatus.updateOnlineServiceStatus, {
      phoneNumber,
      userId,
      isServiceRunning,
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: { id: result },
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const getOnlineServiceStatus = httpAction(async (ctx, request) => {
  try {
    const url = new URL(request.url);
    const phoneNumber = url.searchParams.get("phoneNumber");

    if (!phoneNumber) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing phoneNumber query parameter",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runQuery(api.features.serviceStatus.getOnlineServiceStatus, {
      phoneNumber,
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: result,
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const getOnlineBatchServiceStatus = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { phoneNumbers } = body;

    if (!phoneNumbers || !Array.isArray(phoneNumbers)) {
      return new Response(
        JSON.stringify({
          status: "error",
          error: "Missing or invalid phoneNumbers array",
          timestamp: Date.now(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const result = await ctx.runQuery(api.features.serviceStatus.getOnlineBatchServiceStatus, {
      phoneNumbers,
    });

    return new Response(
      JSON.stringify({
        status: "success",
        data: result,
        timestamp: Date.now(),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        status: "error",
        error: error.message,
        timestamp: Date.now(),
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

/**
 * POST /api/online-bridge/transactions/batch-create/
 * Batch create multiple Online Bridge transactions
 */
export const batchCreateOnlineBridgeTransactions = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { transactions } = body;

      if (!transactions || !Array.isArray(transactions)) {
        return new Response(
          JSON.stringify({ error: "Missing or invalid transactions array" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      // Validate each transaction has required fields
      for (const txn of transactions) {
        if (
          !txn.userId ||
          !txn.senderPhoneNumber ||
          !txn.receiverPhoneNumber ||
          !txn.deviceId ||
          !txn.offerId ||
          txn.amount === undefined ||
          !txn.smsContent ||
          !txn.status
        ) {
          return new Response(
            JSON.stringify({ error: "Invalid transaction data" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
          );
        }
      }

      const result = await ctx.runMutation(
        api.features.onlineBridge.batchCreateOnlineBridgeTransactions,
        { transactions }
      );

      return new Response(
        JSON.stringify({
          status: "success",
          message: `${result.count} transactions created`,
          transactionIds: result.transactionIds,
          count: result.count,
        }),
        {
          status: 201,
          headers: { "Content-Type": "application/json" },
        }
      );
    } catch (error: any) {
      console.error("batchCreateOnlineBridgeTransactionsHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

/**
 * PATCH /api/online-bridge/transactions/batch-update-status/
 * Batch update transaction statuses
 */
export const batchUpdateOnlineBridgeTransactionStatuses = httpAction(
  async (ctx, request) => {
    try {
      const body = await request.json();
      const { updates } = body;

      if (!updates || !Array.isArray(updates)) {
        return new Response(
          JSON.stringify({ error: "Missing or invalid updates array" }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }

      // Validate each update has required fields
      for (const update of updates) {
        if (!update.transactionId || !update.status) {
          return new Response(
            JSON.stringify({ error: "Invalid update data" }),
            { status: 400, headers: { "Content-Type": "application/json" } }
          );
        }
      }

      const result = await ctx.runMutation(
        api.features.onlineBridge.batchUpdateOnlineBridgeTransactionStatuses,
        { updates }
      );

      return new Response(
        JSON.stringify({
          status: "success",
          message: `${result.count} transactions updated`,
          count: result.count,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    } catch (error: any) {
      console.error("batchUpdateOnlineBridgeTransactionStatusesHandler error:", error);
      return new Response(
        JSON.stringify({ error: error.message || "Internal server error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }
);

export const getPhoneByUserId = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  
  // Extract userId from path like: /api/get-phone/user_wkpda399lf
  const pathParts = url.pathname.split('/').filter(p => p);
  const userId = pathParts[pathParts.length - 1]; // Last part is userId

  console.log("📱 getPhoneByUserId called for:", userId);

  if (!userId || userId === "get-phone") {
    return new Response(
      JSON.stringify({ error: "Missing userId in path" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const user = await ctx.runQuery(api.users.getUserById, { userId });

    if (!user) {
      return new Response(
        JSON.stringify({ error: "User not found" }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        userId: user.userId,
        phoneNumber: user.phoneNumber,
        name: user.name,
        email: user.email
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        }
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: `${error}` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const clearUserSubscriptionHttp = httpAction(async (ctx, request) => {
  console.log("🔥 clearUserSubscriptionHttp called");

  const body = await request.json().catch(() => null);
  if (!process.env.ADMIN_SECRET_KEY || body?.secretKey !== process.env.ADMIN_SECRET_KEY) {
    return createResponse("error", null, "Unauthorized");
  }

  const url = new URL(request.url);
  const pathParts = url.pathname.split('/').filter(p => p);
  const userId = pathParts[pathParts.length - 1];

  if (!userId || userId === "clear-subscription") {
    return new Response(
      JSON.stringify({ error: "Missing userId in path" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(internal.users.clearUserSubscription, { userId });

    return new Response(
      JSON.stringify(result),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        }
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: `${error}` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});

export const deleteUserByPhoneHttp = httpAction(async (ctx, request) => {
  console.log("deleteUserByPhoneHttp called");

  const url = new URL(request.url);
  const pathParts = url.pathname.split('/').filter(p => p);
  const phoneNumber = pathParts[pathParts.length - 1];

  if (!phoneNumber || phoneNumber === "delete-user") {
    return new Response(
      JSON.stringify({ error: "Missing phoneNumber in path" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const result = await ctx.runMutation(api.users.deleteUserByPhone, { phoneNumber });

    return new Response(
      JSON.stringify(result),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        }
      }
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ error: `${error}` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});


// ============= USSD HISTORY HTTP ACTIONS =============

export const createUSSDHistory = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const {
    userId, ussdCode, targetNumber, offerName, status, timeTaken, timeStamp, ussdResponse,
    source, dialingSim, isMultiSession, isSimpleUSSD, responseValidatorText,
  } = body;

  if (!userId || !ussdCode || !status || !timeTaken || !timeStamp) {
    return createResponse("error", null, "Missing required fields");
  }

  // Valid statuses — includes PENDING/EXECUTING for web-dial records
  const validStatuses = ["Success", "Failed", "Timeout", "Cancelled", "Validation Failed", "PENDING", "EXECUTING"];
  if (!validStatuses.includes(status)) {
    return createResponse("error", null, "Invalid status value");
  }

  try {
    const historyId = await ctx.runMutation(api.features.ussdHistory.createUSSDHistory, {
      userId,
      ussdCode,
      targetNumber,
      offerName,
      status,
      timeTaken,
      timeStamp,
      ussdResponse,
      source,
      dialingSim,
      isMultiSession,
      isSimpleUSSD,
      responseValidatorText,
    });

    return createResponse("success", { historyId }, "USSD history created successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getPendingWebDials = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const dials = await ctx.runQuery(api.features.ussdHistory.getPendingWebDials, { userId });
    return createResponse("success", { dials }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const markWebDialExecuting = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { historyId } = body;
  if (!historyId) {
    return createResponse("error", null, "Missing historyId");
  }

  try {
    await ctx.runMutation(api.features.ussdHistory.markWebDialExecuting, {
      historyId: historyId as Id<"ussdHistory">,
    });
    return createResponse("success", null, "Marked as executing");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const updateWebDialStatus = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { historyId, status, ussdResponse, timeTaken } = body;
  if (!historyId || !status) {
    return createResponse("error", null, "Missing historyId or status");
  }

  try {
    await ctx.runMutation(api.features.ussdHistory.updateWebDialStatus, {
      historyId: historyId as Id<"ussdHistory">,
      status,
      ussdResponse,
      timeTaken,
    });
    return createResponse("success", null, "Status updated");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getUSSDHistory = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const status = url.searchParams.get("status");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    let history;
    
    if (status && status !== "All") {
      history = await ctx.runQuery(api.features.ussdHistory.getUSSDHistoryByStatus, { 
        userId, 
        status 
      });
    } else {
      history = await ctx.runQuery(api.features.ussdHistory.getUSSDHistory, { userId });
    }

    return createResponse("success", { history }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const getAvailableStatuses = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const statuses = await ctx.runQuery(api.features.ussdHistory.getAvailableStatuses, { userId });
    return createResponse("success", { statuses }, null);
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

export const deleteUSSDHistory = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const historyId = url.searchParams.get("historyId");
  const userId = url.searchParams.get("userId");

  console.log("DELETE USSD HISTORY REQUEST - historyId:", historyId);
  console.log("DELETE USSD HISTORY REQUEST - userId:", userId);

  if (!historyId || !userId) {
    return createResponse("error", null, "Missing historyId or userId");
  }

  try {
    await ctx.runMutation(api.features.ussdHistory.deleteUSSDHistory, {
      historyId: historyId as Id<"ussdHistory">,
      userId
    });

    console.log("USSD HISTORY DELETE SUCCESSFUL");
    return createResponse("success", null, "USSD history deleted successfully");
  } catch (error: any) {
    console.log("USSD HISTORY DELETE FAILED:", error.message);
    return createResponse("error", null, error.message);
  }
});

export const clearUSSDHistory = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const result = await ctx.runMutation(api.features.ussdHistory.clearUSSDHistory, {
      userId
    });

    return createResponse("success", result, "USSD history cleared successfully");
  } catch (error: any) {
    return createResponse("error", null, error.message);
  }
});

// ─── GET all retry configs for a user ────────────────────────────────────────

export const getAllRetryConfigs = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const configs = await ctx.runQuery(
      api.features.retryConfigs.getAllRetryConfigs,
      { userId }
    );
    return createResponse("success", { configs }, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch retry configurations");
  }
});

// ─── POST create retry config ─────────────────────────────────────────────────

export const createRetryConfig = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const {
    userId,
    name,
    timeoutSeconds,
    autoRetryEnabled,
    numberOfRetries,
    retryIntervalMinutes,
    selectedOffers,
    autoRetryConnectionProblems,
  } = body;

  if (
    !userId ||
    !name ||
    timeoutSeconds === undefined ||
    autoRetryEnabled === undefined ||
    numberOfRetries === undefined ||
    retryIntervalMinutes === undefined ||
    !Array.isArray(selectedOffers) ||
    autoRetryConnectionProblems === undefined
  ) {
    return createResponse("error", null, "Missing required fields");
  }

  try {
    const result = await ctx.runMutation(
      api.features.retryConfigs.createRetryConfig,
      {
        userId,
        name,
        timeoutSeconds,
        autoRetryEnabled,
        numberOfRetries,
        retryIntervalMinutes,
        selectedOffers,
        autoRetryConnectionProblems,
      }
    );

    if (result.status === "success") {
      return createResponse("success", { id: result.id }, null);
    } else {
      return createResponse("error", null, result.message);
    }
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to create retry configuration");
  }
});

// ─── PATCH update retry config ────────────────────────────────────────────────

export const updateRetryConfig = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { id, userId, ...updates } = body;

  if (!id || !userId) {
    return createResponse("error", null, "Missing id or userId");
  }

  try {
    const result = await ctx.runMutation(
      api.features.retryConfigs.updateRetryConfig,
      { id, userId, ...updates }
    );

    if (result.status === "success") {
      return createResponse("success", null, null);
    } else {
      return createResponse("error", null, result.message);
    }
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to update retry configuration");
  }
});

// ─── DELETE retry config ──────────────────────────────────────────────────────

export const deleteRetryConfig = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { id, userId } = body;

  if (!id || !userId) {
    return createResponse("error", null, "Missing id or userId");
  }

  try {
    const result = await ctx.runMutation(
      api.features.retryConfigs.deleteRetryConfig,
      { id, userId }
    );

    if (result.status === "success") {
      return createResponse("success", null, null);
    } else {
      return createResponse("error", null, result.message);
    }
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to delete retry configuration");
  }
});

export const getUssdCodesHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  try {
    const result = await ctx.runQuery(api.features.ussdCodes.getUssdCodes, {});
    return createResponse("success", result, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch USSD codes");
  }
});

export const updateUssdCodesHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { airtimeUssdCode, bongaUssdCode } = body;

  if (!airtimeUssdCode || !bongaUssdCode) {
    return createResponse("error", null, "Missing airtimeUssdCode or bongaUssdCode");
  }

  try {
    const result = await ctx.runMutation(
      api.features.ussdCodes.upsertUssdCodes,
      { airtimeUssdCode, bongaUssdCode }
    );
    return createResponse("success", null, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to update USSD codes");
  }
});

export const getModeSettings = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId query parameter");
  }

  try {
    const result = await ctx.runQuery(
      api.features.userModeSettings.getUserModeSettings,
      { userId }
    );
    return createResponse("success", result, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch mode settings");
  }
});

export const updateModeSettings = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, isNormalMode, isSimpleMode, isAdvancedMode } = body;

  if (!userId) {
    return createResponse("error", null, "Missing userId");
  }

  if (
    typeof isNormalMode !== "boolean" ||
    typeof isSimpleMode !== "boolean" ||
    typeof isAdvancedMode !== "boolean"
  ) {
    return createResponse("error", null, "isNormalMode, isSimpleMode and isAdvancedMode must be booleans");
  }

  try {
    await ctx.runMutation(
      api.features.userModeSettings.upsertUserModeSettings,
      { userId, isNormalMode, isSimpleMode, isAdvancedMode }
    );
    return createResponse("success", null, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, "Failed to update mode settings");
  }
});


export const insertLogsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
 
  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }
 
  const { logs } = body;

  if (!Array.isArray(logs) || logs.length === 0) {
    return createResponse("error", null, "Missing or empty logs array");
  }

  const sanitizedLogs = logs.map((log: any) => {
    const entry = { ...log };
    if (entry.userId === null) delete entry.userId;
    return entry;
  });

  try {
    const result = await ctx.runMutation(
      api.features.appLogs.insertLogs,
      { logs: sanitizedLogs }
    );
    return createResponse("success", result, null);
  } catch (error) {
    console.error(error);
    return createResponse("error", null, `Failed to insert logs: ${error instanceof Error ? error.message : String(error)}`);
  }
});

// GET /api/logs?manufacturer=samsung&limit=200
// GET /api/logs?sessionId=abc123
// GET /api/logs?userId=user_xxx&limit=200
export const getLogsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") {
    return createResponse("error", null, "Method not allowed");
  }

  const url = new URL(request.url);
  const manufacturer = url.searchParams.get("manufacturer");
  const sessionId = url.searchParams.get("sessionId");
  const userId = url.searchParams.get("userId");
  const tag = url.searchParams.get("tag") ?? undefined;
  const limit = url.searchParams.get("limit")
    ? parseInt(url.searchParams.get("limit")!)
    : undefined;

  try {
    if (manufacturer) {
      const logs = await ctx.runQuery(api.features.appLogs.getLogsByManufacturer, {
        manufacturer,
        limit,
        tag,
      });
      return createResponse("success", { logs }, null);
    }

    if (sessionId) {
      const logs = await ctx.runQuery(api.features.appLogs.getLogsBySession, {
        sessionId,
      });
      return createResponse("success", { logs }, null);
    }

    if (userId) {
      const logs = await ctx.runQuery(api.features.appLogs.getLogsByUser, {
        userId,
        limit,
      });
      return createResponse("success", { logs }, null);
    }

    return createResponse("error", null, "Provide manufacturer, sessionId, or userId query param");
  } catch (error) {
    console.error(error);
    return createResponse("error", null, `Failed to fetch logs: ${error instanceof Error ? error.message : String(error)}`);
  }
});


export const deleteLogsHandler = httpAction(async (ctx, _request) => {
  try {
    await ctx.runMutation(internal.features.appLogs.clearAllLogsScheduled, {});
    return createResponse("success", { message: "Log deletion started." });
  } catch (e) {
    return createResponse("error", null, `Failed to start log deletion: ${e}`);
  }
});

// health_check.sh liveness probe — see logsHealthCheck in appLogs.ts for what this actually checks.
export const logsHealthCheckHttp = httpAction(async (ctx, _request) => {
  try {
    const result = await ctx.runMutation(api.features.appLogs.logsHealthCheck, {});
    return createResponse("success", result);
  } catch (e) {
    return createResponse("error", null, `Health check failed: ${e}`);
  }
});

// ============= ADMIN: CLEAR ALL DATA =============

const ALL_TABLES = [
  "users","bundles", "subscription_price", "mpesa_transactions",
  "sms", "scheduled_events", "stores", "notifications", "blacklist",
  "otps", "cooldownTimers", "system", "transactions", "mpesaMessages",
  "userSenderRelations", "promoCodes", "promoUsers", "airtimeTransactions",
  "deviceSessions", "bridgeOffers", "bridgeDevices", "bridgeWhitelist",
  "bridgeTransactions", "totalCommission", "onlineBridgeOffers",
  "onlineBridgeDevices", "onlineBridgeWhitelist", "onlineBridgeTransactions",
  "serviceStatus", "deviceHeartbeats", "onlineServiceStatus", "ussdHistory",
  "retryConfigs", "ussdCodes", "userModeSettings", "appLogs",
  "emailTokens", "commissionByType", "autoSaverStats", "fcmTokens",
  "balanceRequests", "autoTopupSettings", "autoTopupWatch", "autoTopupHistory",
  "phoneProfiles",
];

export const clearAllDataHandler = httpAction(async (ctx, request) => {
  try {
    const body = await request.json();
    const { secretKey } = body;

    const expectedKey = process.env.ADMIN_SECRET_KEY;

    if (!expectedKey) {
      return createResponse("error", null, "ADMIN_SECRET_KEY environment variable is not set");
    }

    if (secretKey !== expectedKey) {
      return createResponse("error", null, "Unauthorized");
    }

    const clearTable = async (table: string) => {
      let totalDeleted = 0;
      let deleted = 0;
      do {
        deleted = await ctx.runMutation(internal.internalAdmin.clearTableBatch, { table });
        totalDeleted += deleted;
      } while (deleted > 0);
      return totalDeleted;
    };

    const settled = await Promise.allSettled(ALL_TABLES.map((table) => clearTable(table)));

    const results: Record<string, number> = {};
    const failed: Record<string, string> = {};

    ALL_TABLES.forEach((table, i) => {
      const outcome = settled[i];
      if (outcome.status === "fulfilled") {
        results[table] = outcome.value;
      } else {
        failed[table] = outcome.reason?.message ?? String(outcome.reason);
      }
    });

    return createResponse("success", { deleted: results, failed });
  } catch (e) {
    return createResponse("error", null, `Failed to clear data: ${e}`);
  }
});

// HTTP Action to set or unset admin by email
export const setAdminByEmailHttp = httpAction(async (ctx, request) => {
  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { email, isAdmin } = body ?? {};

  if (!email || typeof email !== "string") {
    return createResponse("error", null, "Missing or invalid 'email' field");
  }
  if (typeof isAdmin !== "boolean") {
    return createResponse("error", null, "Missing or invalid 'isAdmin' field (must be true or false)");
  }

  try {
    const result = await ctx.runMutation(api.users.setAdminByEmail, { email, isAdmin });
    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }
    return createResponse("success", { message: result.message });
  } catch (e) {
    return createResponse("error", null, `Failed to update admin status: ${e}`);
  }
});

export const updateUserProfile = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, name, email } = body ?? {};

  if (!userId || typeof userId !== "string") {
    return createResponse("error", null, "Missing or invalid 'userId' field");
  }

  try {
    const result = await ctx.runMutation(api.users.updateUserProfile, { userId, name, email });
    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }
    return createResponse("success", { message: result.message });
  } catch (e) {
    return createResponse("error", null, `Failed to update profile: ${e}`);
  }
});

export const checkPhoneAvailabilityHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");
  const userId = url.searchParams.get("userId");

  if (!phoneNumber || typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    return createResponse("error", null, "Missing or invalid 'phoneNumber' parameter");
  }
  if (!userId || typeof userId !== "string") {
    return createResponse("error", null, "Missing or invalid 'userId' parameter");
  }

  try {
    const result = await ctx.runQuery(api.users.checkPhoneAvailability, {
      phoneNumber,
      requestingUserId: userId,
    });
    return createResponse("success", result);
  } catch (e) {
    return createResponse("error", null, `Failed to check phone availability: ${e}`);
  }
});

export const changePhoneNumberHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, newPhoneNumber } = body ?? {};

  if (!userId || typeof userId !== "string") {
    return createResponse("error", null, "Missing or invalid 'userId' field");
  }
  if (!newPhoneNumber || typeof newPhoneNumber !== "string" || newPhoneNumber.trim().length === 0) {
    return createResponse("error", null, "Missing or invalid 'newPhoneNumber' field");
  }

  try {
    const result = await ctx.runMutation(api.users.changePhoneNumber, {
      userId,
      newPhoneNumber: newPhoneNumber.trim(),
    });
    if (result.status === "error") {
      return createResponse("error", null, result.message);
    }
    return createResponse("success", { message: result.message });
  } catch (e) {
    return createResponse("error", null, `Failed to change phone number: ${e}`);
  }
});

export const sendPhoneOtpHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { userId, phoneNumber } = body ?? {};

  if (!userId || typeof userId !== "string") {
    return createResponse("error", null, "Missing or invalid 'userId' field");
  }
  if (!phoneNumber || typeof phoneNumber !== "string" || phoneNumber.trim().length === 0) {
    return createResponse("error", null, "Missing or invalid 'phoneNumber' field");
  }

  try {
    const result = await ctx.runAction(api.actions.phoneVerification.sendPhoneVerificationOtp, {
      userId,
      phoneNumber: phoneNumber.trim(),
    });
    if (!result.success) {
      return createResponse("error", null, result.message ?? "Failed to send OTP");
    }
    return createResponse("success", { message: "OTP sent" });
  } catch (e) {
    return createResponse("error", null, `Failed to send OTP: ${e}`);
  }
});

export const sendEmailTokenHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { email, userId } = body ?? {};
  if (!email || !userId) {
    return createResponse("error", null, "Missing email or userId");
  }

  try {
    const result = await ctx.runAction(api.actions.email.sendEmailToken, { email, userId });
    if (!result.success) {
      return createResponse("error", null, result.message ?? "Failed to send token");
    }
    return createResponse("success", {
      message: "Token sent",
      devToken: result.devToken ?? null,
    });
  } catch (e) {
    return createResponse("error", null, `Failed to send token: ${e}`);
  }
});

export const verifyEmailTokenHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { email, token } = body ?? {};
  if (!email || !token) {
    return createResponse("error", null, "Missing email or token");
  }

  try {
    const result = await ctx.runMutation(api.features.emailTokens.verifyEmailToken, { email, token });
    if (!result.success) {
      return createResponse("error", null, result.message ?? "Invalid token");
    }
    return createResponse("success", { message: "Token verified" });
  } catch (e) {
    return createResponse("error", null, `Verification failed: ${e}`);
  }
});

// Ensure a user exists in Clerk (find by email, or create via Backend API)
export const ensureClerkUser = httpAction(async (_ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }

  const { email, firstName, lastName } = body ?? {};
  if (!email) {
    return createResponse("error", null, "Missing email");
  }

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) {
    return createResponse("error", null, "Server misconfiguration: missing CLERK_SECRET_KEY");
  }

  try {
    // 1. Try to find existing user by email
    const searchResp = await fetch(
      `https://api.clerk.com/v1/users?email_address=${encodeURIComponent(email)}&limit=1`,
      { headers: { Authorization: `Bearer ${secretKey}` } }
    );
    if (searchResp.ok) {
      const users: any[] = await searchResp.json();
      if (users.length > 0) {
        return createResponse("success", { clerkUserId: users[0].id, isNew: false });
      }
    }

    // 2. User not found — create via Backend API
    const createResp = await fetch("https://api.clerk.com/v1/users", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email_address: [email],
        first_name: firstName ?? "",
        last_name: lastName ?? "",
        skip_password_requirement: true,
        skip_password_checks: true,
      }),
    });

    const created = await createResp.json();
    if (!createResp.ok) {
      console.error("Clerk create user failed:", JSON.stringify(created));
      return createResponse("error", null, created?.errors?.[0]?.message ?? "Failed to create Clerk user");
    }

    return createResponse("success", { clerkUserId: created.id, isNew: true });
  } catch (e) {
    console.error("ensureClerkUser error:", e);
    return createResponse("error", null, `Internal error: ${e}`);
  }
});

// ============= STATS SYNC HANDLERS =============

export const upsertCommissionByTypeHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }
  const { userId, day, offerType, commissionAmount, salesCount } = body;
  if (!userId || day === undefined || !offerType || commissionAmount === undefined || salesCount === undefined) {
    return createResponse("error", null, "Missing required fields");
  }
  try {
    const result = await ctx.runMutation(api.features.statistics.upsertCommissionByType, {
      userId,
      day,
      offerType,
      commissionAmount,
      salesCount,
    });
    return createResponse("success", result);
  } catch (e: any) {
    console.error("upsertCommissionByType error:", e);
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const upsertAutoSaverStatsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return createResponse("error", null, "Invalid JSON body");
  }
  const { userId, day, savedCount, skippedCount } = body;
  if (!userId || day === undefined || savedCount === undefined || skippedCount === undefined) {
    return createResponse("error", null, "Missing required fields");
  }
  try {
    const result = await ctx.runMutation(api.features.statistics.upsertAutoSaverStats, {
      userId,
      day,
      savedCount,
      skippedCount,
    });
    return createResponse("success", result);
  } catch (e: any) {
    console.error("upsertAutoSaverStats error:", e);
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const registerWebSessionHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try { body = await request.json(); } catch {
    return createResponse("error", null, "Invalid JSON body");
  }
  const { userId } = body ?? {};
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const result = await ctx.runMutation(api.users.registerWebSession, { userId });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const registerFcmTokenHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, deviceId, token } = body ?? {};
  if (!userId || !deviceId || !token) return createResponse("error", null, "Missing userId, deviceId or token");
  try {
    await ctx.runMutation(api.features.balanceRequests.upsertFcmToken, { userId, deviceId, token });
    return createResponse("success", { message: "FCM token registered" });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getFcmTokenHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId query parameter");
  try {
    const token = await ctx.runQuery(api.features.balanceRequests.getFcmToken, { userId });
    return createResponse("success", token ?? null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const submitBalanceResultHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { requestId, airtimeBalance, bongaPoints, expiryDate } = body ?? {};
  if (!requestId || !airtimeBalance || bongaPoints === undefined) return createResponse("error", null, "Missing fields");
  try {
    const result = await ctx.runMutation(api.features.balanceRequests.submitBalanceResult, {
      requestId, airtimeBalance, bongaPoints, expiryDate,
    });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// ── Blacklist HTTP handlers ───────────────────────────────────────────────────

export const getBlacklistHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId parameter");
  try {
    const entries = await ctx.runQuery(api.features.blacklist.getPhoneNumbers, { userId });
    return createResponse("success", { blacklist: entries });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const addToBlacklistHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, phoneNumber } = body ?? {};
  if (!userId || !phoneNumber) return createResponse("error", null, "Missing userId or phoneNumber");
  try {
    const result = await ctx.runMutation(api.features.blacklist.addPhoneNumberFromAPI, { userId, phoneNumber });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const removeFromBlacklistHttp = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { id, userId } = body ?? {};
  if (!id || !userId) return createResponse("error", null, "Missing id or userId");
  try {
    await ctx.runMutation(api.features.blacklist.removePhoneNumberById, { id, userId });
    return createResponse("success", null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Get pending store-purchase SKIP entries for Android to record locally (replaces the old
// SKIP| SMS — see payBundle in actions/transactions.ts).
export const getPendingSkipsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") return createResponse("error", null, "Method not allowed");
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const skips = await ctx.runQuery(api.features.skips.getPendingSkips, { userId });
    return createResponse("success", { skips });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Android calls this once it has written a SKIP entry into its local skip list — payBundle is
// polling for this before it lets the STK push fire.
export const acknowledgeSkipHttp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { skipId } = body ?? {};
  if (!skipId) return createResponse("error", null, "Missing skipId");
  try {
    const result = await ctx.runMutation(api.features.skips.acknowledgeSkip, { skipId });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Get pending website-initiated transaction deletions for Android to apply locally — see
// pendingDeletions.ts. Same live-push mechanism as getPendingSkipsHttp above.
export const getPendingDeletionsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") return createResponse("error", null, "Method not allowed");
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const deletions = await ctx.runQuery(api.features.pendingDeletions.getPendingDeletions, { userId });
    return createResponse("success", { deletions });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Android calls this once it has removed the record from its local database.
export const acknowledgeDeletionHttp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { deletionId } = body ?? {};
  if (!deletionId) return createResponse("error", null, "Missing deletionId");
  try {
    const result = await ctx.runMutation(api.features.pendingDeletions.acknowledgeDeletion, { deletionId });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Batch version — acknowledges a whole fetched page of deletions in one call instead of one
// HTTP round-trip per item. See acknowledgeDeletions in pendingDeletions.ts for why.
export const acknowledgeDeletionsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { deletionIds } = body ?? {};
  if (!Array.isArray(deletionIds) || deletionIds.length === 0) {
    return createResponse("error", null, "Missing or empty deletionIds");
  }
  try {
    const result = await ctx.runMutation(api.features.pendingDeletions.acknowledgeDeletions, { deletionIds });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Get pending store mpesa messages for Android to process
export const getPendingStoreMpesaMessagesHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") return createResponse("error", null, "Method not allowed");
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const messages = await ctx.runQuery(api.features.mpesaMessages.getPendingStoreMpesaMessages, { userId });
    return createResponse("success", { messages });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Mark a store mpesa message as processed by Android
export const markStoreMessageAndroidProcessedHttp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { messageId } = body ?? {};
  if (!messageId) return createResponse("error", null, "Missing messageId");
  try {
    await ctx.runMutation(api.features.mpesaMessages.markStoreMessageAndroidProcessed, { messageId });
    return createResponse("success", null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Get messages pending web retry for Android to process
export const getPendingWebRetriesHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") return createResponse("error", null, "Method not allowed");
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const messages = await ctx.runQuery(api.features.mpesaMessages.getPendingWebRetries, { userId });
    return createResponse("success", { messages });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Fix 2: cloud-side pending list for Android's one-time reconciliation (see getPendingForReconcile).
export const getPendingMpesaForReconcileHttp = httpAction(async (ctx, request) => {
  if (request.method !== "GET") return createResponse("error", null, "Method not allowed");
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  const since = url.searchParams.get("since");
  if (!userId) return createResponse("error", null, "Missing userId");
  try {
    const sinceTime = since ? Number(since) : 0;
    const messages = await ctx.runQuery(api.features.mpesaMessages.getPendingForReconcile, {
      userId,
      sinceTime,
    });
    return createResponse("success", { messages });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Manual cleanup — delete old "pending" mpesa messages for a user.
// POST body: { userId, before (epoch ms), dryRun (default true), limit? }
// dryRun:true previews (count + sample, no delete); dryRun:false deletes. Run until moreLikely=false.
export const deleteOldPendingMessagesHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, before, dryRun, limit } = body ?? {};
  if (!userId) return createResponse("error", null, "Missing userId");
  if (typeof before !== "number") return createResponse("error", null, "Missing/invalid 'before' (epoch ms number)");
  try {
    const result = await ctx.runMutation(api.features.mpesaMessages.deleteOldPendingMessages, {
      userId,
      before,
      dryRun: dryRun ?? true,
      limit,
    });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// Clear webRetryRequested flag after Android picks up the retry
export const clearWebRetryFlagHttp = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { messageId } = body ?? {};
  if (!messageId) return createResponse("error", null, "Missing messageId");
  try {
    await ctx.runMutation(api.features.mpesaMessages.clearWebRetryFlag, { messageId });
    return createResponse("success", null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// ── AutoTopup HTTP handlers ───────────────────────────────────────────────────

export const upsertAutoTopupSettingsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, isEnabled } = body ?? {};
  if (!userId || isEnabled === undefined) return createResponse("error", null, "Missing userId or isEnabled");
  try {
    const result = await ctx.runMutation(api.features.autoTopup.upsertSettings, { userId, isEnabled });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const upsertAutoTopupWatchHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, originalMessageId, phoneNumber, originalAmount, originalBundleName, failedAt } = body ?? {};
  if (!userId || !originalMessageId || !phoneNumber || originalAmount === undefined || !originalBundleName || !failedAt)
    return createResponse("error", null, "Missing required fields");
  try {
    const result = await ctx.runMutation(api.features.autoTopup.upsertWatch, {
      userId, originalMessageId, phoneNumber, originalAmount, originalBundleName, failedAt,
    });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const deleteAutoTopupWatchHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { id, userId } = body ?? {};
  if (!id || !userId) return createResponse("error", null, "Missing id or userId");
  try {
    await ctx.runMutation(api.features.autoTopup.deleteWatch, { id, userId });
    return createResponse("success", null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const insertAutoTopupHistoryHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, phoneNumber, originalAmount, topupAmount, combinedAmount, bundleDelivered, completedAt } = body ?? {};
  if (!userId || !phoneNumber || originalAmount === undefined || topupAmount === undefined ||
      combinedAmount === undefined || !bundleDelivered || !completedAt)
    return createResponse("error", null, "Missing required fields");
  try {
    const result = await ctx.runMutation(api.features.autoTopup.insertHistory, {
      userId, phoneNumber, originalAmount, topupAmount, combinedAmount, bundleDelivered, completedAt,
    });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// ── Bridge AutoTopup HTTP handlers ──────────────────────────────────────────────

export const upsertBridgeAutoTopupSettingsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, isEnabled } = body ?? {};
  if (!userId || isEnabled === undefined) return createResponse("error", null, "Missing userId or isEnabled");
  try {
    const result = await ctx.runMutation(api.features.bridgeAutoTopup.upsertSettings, { userId, isEnabled });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const upsertBridgeAutoTopupWatchHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, originalMessageId, phoneNumber, originalAmount, reason, failedAt } = body ?? {};
  if (!userId || !originalMessageId || !phoneNumber || originalAmount === undefined || !reason || !failedAt)
    return createResponse("error", null, "Missing required fields");
  try {
    const result = await ctx.runMutation(api.features.bridgeAutoTopup.upsertWatch, {
      userId, originalMessageId, phoneNumber, originalAmount, reason, failedAt,
    });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const deleteBridgeAutoTopupWatchHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { id, userId } = body ?? {};
  if (!id || !userId) return createResponse("error", null, "Missing id or userId");
  try {
    await ctx.runMutation(api.features.bridgeAutoTopup.deleteWatch, { id, userId });
    return createResponse("success", null);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const insertBridgeAutoTopupHistoryHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { userId, phoneNumber, originalAmount, topupAmount, combinedAmount, bridgeOfferName, deviceName, bridgedAt } = body ?? {};
  if (!userId || !phoneNumber || originalAmount === undefined || topupAmount === undefined ||
      combinedAmount === undefined || !bridgeOfferName || !deviceName || !bridgedAt)
    return createResponse("error", null, "Missing required fields");
  try {
    const result = await ctx.runMutation(api.features.bridgeAutoTopup.insertHistory, {
      userId, phoneNumber, originalAmount, topupAmount, combinedAmount, bridgeOfferName, deviceName, bridgedAt,
    });
    return createResponse("success", { id: result.id });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// ============= PHONE PROFILES =============

export const getPhoneProfileByPhone = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const phoneNumber = url.searchParams.get("phoneNumber");
  if (!phoneNumber) return createResponse("error", null, "Missing phoneNumber query parameter");
  try {
    const profile = await ctx.runQuery(api.features.phoneProfiles.getProfileByPhone, { phoneNumber });
    return createResponse("success", profile);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getOrCreatePhoneProfileHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") return createResponse("error", null, "Method not allowed");
  let body;
  try { body = await request.json(); } catch { return createResponse("error", null, "Invalid JSON"); }
  const { ownerId, phoneNumber, displayName } = body ?? {};
  if (!ownerId || !phoneNumber) return createResponse("error", null, "Missing ownerId or phoneNumber");
  try {
    const result = await ctx.runMutation(api.features.phoneProfiles.getOrCreateProfile, {
      ownerId,
      phoneNumber,
      displayName,
    });
    return createResponse("success", { profileId: result.profileId, isNew: result.isNew });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getServerPatternOffersHttp = httpAction(async (ctx, _request) => {
  try {
    const offers = await ctx.runQuery(api.features.serverPatternOffers.getAllActive, {});
    return createResponse("success", { offers });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getServerSafAppOffersHttp = httpAction(async (ctx, _request) => {
  try {
    const offers = await ctx.runQuery(api.features.serverSafAppOffers.getAllActive, {});
    return createResponse("success", { offers });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const setSafAppSwitchHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || typeof body.userId !== "string" || !body.userId || typeof body.enabled !== "boolean") {
    return createResponse("error", null, "userId (string) and enabled (boolean) are required");
  }
  try {
    const result = await ctx.runMutation(api.features.bundles.setSafAppSwitch, {
      userId: body.userId,
      enabled: body.enabled,
    });
    if (result?.status !== "success") {
      return createResponse("error", null, (result as any)?.message ?? "Failed to save the SafApp switch");
    }
    return createResponse("success", result, "SafApp switch saved");
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const setBundleRetrySettingsHttp = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return createResponse("error", null, "Invalid JSON body");
  }
  if (!body || typeof body.userId !== "string" || !body.userId || !Array.isArray(body.items)) {
    return createResponse("error", null, "userId (string) and items (array) are required");
  }
  try {
    const result = await ctx.runMutation(api.features.bundles.setBundleRetrySettings, {
      userId: body.userId,
      items: body.items,
    });
    return createResponse("success", result, "Retry settings saved");
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getAppConfigHttp = httpAction(async (ctx, _request) => {
  try {
    const config = await ctx.runQuery(api.features.appConfig.get, {});
    return createResponse("success", { minimumVersion: config.minimumVersion });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const checkAccessHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const email = url.searchParams.get("email") ?? undefined;
  const phoneNumber = url.searchParams.get("phoneNumber") ?? undefined;

  try {
    const result = await ctx.runQuery(api.features.appConfig.checkAccess, { email, phoneNumber });
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getTransactionCountsHttp = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");
  if (!userId) return createResponse("error", null, "Missing userId parameter");

  try {
    const [mpesa, scheduled, dialer] = await Promise.all([
      ctx.runQuery(api.features.mpesaMessages.getCountsByUserId, { userId }),
      ctx.runQuery(api.features.scheduled_events.getCountsByUserId, { userId }),
      ctx.runQuery(api.features.ussdHistory.getCountsByUserId, { userId }),
    ]);

    return createResponse("success", {
      mpesa,
      scheduled,
      dialer,
      combined: {
        total:      mpesa.total + scheduled.total + dialer.total,
        successful: mpesa.successful + scheduled.successful + dialer.successful,
        failed:     mpesa.failed + scheduled.failed + dialer.failed,
        pending:    mpesa.pending + scheduled.pending + dialer.pending,
      }
    });
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

export const getDistinctUserCountTodayHttp = httpAction(async (ctx) => {
  try {
    const result = await ctx.runQuery(api.features.mpesaMessages.getDistinctUserCountForToday, {});
    return createResponse("success", result);
  } catch (e: any) {
    return createResponse("error", null, `Failed: ${e.message}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Offer Time Configs — storage/cross-device sync only (no website UI). See
// project_offer_time_config_feature memory (Android repo) / plan "enumerated-splashing-wadler".
// ─────────────────────────────────────────────────────────────────────────────────────────────

export const getOfferTimeConfigs = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const configs = await ctx.runQuery(api.features.offerTimeConfigs.getOfferTimeConfigs, { userId });
    return createResponse("success", { configs }, null);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch offer time configs");
  }
});

export const createOfferTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  try {
    const result = await ctx.runMutation(api.features.offerTimeConfigs.createOfferTimeConfigFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const updateOfferTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const result = await ctx.runMutation(api.features.offerTimeConfigs.updateOfferTimeConfigFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const deleteOfferTimeConfig = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const { id, userId } = body;
    await ctx.runMutation(api.features.offerTimeConfigs.deleteOfferTimeConfigFromAPI, { id, userId });
    return createResponse("success", null, "Time Config deleted successfully");
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Offer Fallback Configs — storage/cross-device sync only (no website UI). See the Android
// repo's OfferFallbackConfigEntity for the full design.
// ─────────────────────────────────────────────────────────────────────────────────────────────

export const getOfferFallbackConfigs = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const configs = await ctx.runQuery(api.features.offerFallbackConfigs.getOfferFallbackConfigs, { userId });
    return createResponse("success", { configs }, null);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch offer fallback configs");
  }
});

export const createOfferFallbackConfig = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  try {
    const result = await ctx.runMutation(api.features.offerFallbackConfigs.createOfferFallbackConfigFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const updateOfferFallbackConfig = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const result = await ctx.runMutation(api.features.offerFallbackConfigs.updateOfferFallbackConfigFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const deleteOfferFallbackConfig = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const { id, userId } = body;
    await ctx.runMutation(api.features.offerFallbackConfigs.deleteOfferFallbackConfigFromAPI, { id, userId });
    return createResponse("success", null, "Fallback Config deleted successfully");
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Repeat Purchase Top-up — storage/cross-device sync only (no website UI). Held payments stay on
// the phone and are not synced.
// ─────────────────────────────────────────────────────────────────────────────────────────────

export const getRepeatTopup = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const userId = url.searchParams.get("userId");

  if (!userId) {
    return createResponse("error", null, "Missing userId parameter");
  }

  try {
    const result = await ctx.runQuery(api.features.repeatTopup.getRepeatTopup, { userId });
    return createResponse("success", result, null);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, "Failed to fetch repeat top-up settings");
  }
});

export const createRepeatTopupPair = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  try {
    const result = await ctx.runMutation(api.features.repeatTopup.createRepeatTopupPairFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const updateRepeatTopupPair = httpAction(async (ctx, request) => {
  if (request.method !== "PATCH") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const result = await ctx.runMutation(api.features.repeatTopup.updateRepeatTopupPairFromAPI, body);
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const deleteRepeatTopupPair = httpAction(async (ctx, request) => {
  if (request.method !== "DELETE") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.id || !body.userId) {
    return createResponse("error", null, "Missing id or userId in request body");
  }

  try {
    const { id, userId } = body;
    await ctx.runMutation(api.features.repeatTopup.deleteRepeatTopupPairFromAPI, { id, userId });
    return createResponse("success", null, "Repeat Top-up pair deleted successfully");
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});

export const setRepeatTopupEnabled = httpAction(async (ctx, request) => {
  if (request.method !== "POST") {
    return createResponse("error", null, "Method not allowed");
  }

  let body;
  try {
    body = await request.json();
  } catch (error) {
    return createResponse("error", null, "Invalid JSON body");
  }

  if (!body || !body.userId || typeof body.isEnabled !== "boolean") {
    return createResponse("error", null, "Missing userId or isEnabled in request body");
  }

  try {
    const result = await ctx.runMutation(api.features.repeatTopup.setRepeatTopupEnabledFromAPI, {
      userId: body.userId,
      isEnabled: body.isEnabled,
    });
    return createResponse(result.status === "success" ? "success" : "error", result.data, result.message);
  } catch (error: any) {
    console.error(error);
    return createResponse("error", null, error.message);
  }
});
