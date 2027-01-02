import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    name: v.string(),
    email: v.string(),
    userId: v.string(),
    isAdmin: v.boolean(),
    isSubscribed: v.optional(v.boolean()),
    // Mirror of the phone's SafApp ON/OFF switch (phone is the source of truth; it pushes this).
    safAppEnabled: v.optional(v.boolean()),
    isSubscriptionEndingSMSsent: v.optional(v.boolean()),
    profileImage: v.string(),
    suspended: v.boolean(),
    storageID: v.optional(v.string()),
    subscriptionEnds: v.optional(v.number()),
    subscriptionId: v.optional(v.string()),
    // Readable copies for people reading the table, East Africa time "YYYY-MM-DD HH:mm".
    // subscriptionEndDate = end of the last days subscription (kept after expiry, blanked only by
    // a manual clear); subscriptionUpdatedAt = last time a days subscription changed.
    // Written only via convex/subscriptionDates.ts helpers.
    subscriptionEndDate: v.optional(v.string()),
    subscriptionUpdatedAt: v.optional(v.string()),
    // Token Subscription — a separate, no-expiry usage pool alongside the days-based subscription
    // above. A valid days-subscription always takes precedence for gating dials; tokens are only
    // drawn from once it's absent/expired. Never wiped by a cron (unlike subscriptionEnds), only
    // ever changed by a purchase credit or a successful-dial deduction. See project_token_subscription_feature.
    tokenBalance: v.optional(v.number()),
    phoneNumber: v.optional(v.string()),
    webSessionToken: v.optional(v.string()),
    // Cleaned-up copy of phoneNumber (formatting stripped, Kenyan-number rules applied — see
    // normalizePhoneNumber in users.ts), kept in sync at every phoneNumber write site. Lets
    // getUserByPhoneNormalized do a direct indexed lookup instead of scanning+normalizing every
    // user. Backfilled once for pre-existing users via backfillNormalizedPhoneNumbers (2026-08-11).
    normalizedPhoneNumber: v.optional(v.string()),
  })
    .index("by_user_id", ["userId"])
    .index("by_checkoutRequestID", ["subscriptionId"])
    .index("by_email", ["email"])
    // Lets checkExpiry (crons.ts, runs every 30s) find subscribed users directly instead of
    // scanning the whole table — added 2026-08-11, see checkExpiry in users.ts.
    .index("by_isSubscribed", ["isSubscribed"])
    .index("by_normalizedPhoneNumber", ["normalizedPhoneNumber"])
    // Exact-match raw phoneNumber lookup — used by getUserIdByPhone (2026-08-11). Separate from
    // by_normalizedPhoneNumber above since this one matches the raw stored string as-is.
    .index("by_phoneNumber", ["phoneNumber"]),

  bundles: defineTable({
    userId: v.string(),
    status: v.union(v.literal("available"), v.literal("disabled")),
    offerName: v.string(),
    bundlesUSSD: v.string(),
    duration: v.string(),
    price: v.number(),
    commission: v.optional(v.number()),
    isMultiSession: v.boolean(),
    isSimpleUSSD: v.optional(v.boolean()),
    responseValidatorText: v.optional(v.string()),
    autoReschedule: v.optional(v.string()),
    dialingSIM: v.union(v.literal("SIM1"), v.literal("SIM2")),
    offerType: v.optional(v.union(
    v.literal("Data"),
    v.literal("SMS"),
    v.literal("Minutes"),
    v.literal("Airtime"),
    v.literal("Bundles"),
    v.literal("Other"))
  ),
    // True only for bundles whose multi-step USSD recipe lives in patternOfferSteps
    // (added via the app's Smart Offers catalog). Plain multi-session bundles created
    // manually never set this and never have pattern steps — that's expected, not data loss.
    isPatternOffer: v.optional(v.boolean()),
    isSafAppOffer: v.optional(v.boolean()),
    safAppOfferId: v.optional(v.string()),
    // Per-offer Auto Retry settings, written by the app. Missing means the app's defaults apply.
    autoRetryEnabled: v.optional(v.boolean()),
    numberOfRetries: v.optional(v.number()),
    retryIntervalMinutes: v.optional(v.number()),
    timeoutSeconds: v.optional(v.number()),
    autoRetryConnectionProblems: v.optional(v.boolean()),
  }).index("by_user", ["userId"]),

  // Pairs two offers sharing a price with daily time windows, so the Android app can
  // auto-switch which one is "active" as Safaricom rotates offers by time of day (e.g. "Ksh 10"
  // is a completely different USSD flow 00:00-14:00 vs 14:00-23:59). Storage/cross-device sync
  // only — deliberately no website UI reads/writes this table. See
  // project_offer_time_config_feature memory (Android repo) / plan "enumerated-splashing-wadler".
  offerTimeConfigs: defineTable({
    userId: v.string(),
    price: v.number(),
    isEnabled: v.boolean(),
    variantAKind: v.union(v.literal("NORMAL"), v.literal("PATTERN")),
    variantAStartTime: v.string(),   // "hh:mm am/pm"
    variantAEndTime: v.string(),
    variantABundleId: v.optional(v.string()),
    variantAServerOfferId: v.optional(v.string()),
    variantAPatternSnapshotJson: v.optional(v.string()),
    // "NONE" = single-offer schedule, no partner variant to switch to.
    variantBKind: v.union(v.literal("NORMAL"), v.literal("PATTERN"), v.literal("NONE")),
    variantBStartTime: v.string(),
    variantBEndTime: v.string(),
    variantBBundleId: v.optional(v.string()),
    variantBServerOfferId: v.optional(v.string()),
    variantBPatternSnapshotJson: v.optional(v.string()),
  }).index("by_user", ["userId"]),

  // Pairs a "main" offer with a "secondary" offer. When the main offer's USSD dial comes back
  // "Already Recommended", the Android app dials the secondary offer for that same customer
  // instead of the usual repeat-purchase/reschedule/watch/bot handling — and if the secondary
  // offer's own dial is ALSO "Already Recommended", the app checks whether the secondary is
  // itself the "main" of another config and keeps following that chain. Directional
  // (main -> secondary), unlike offerTimeConfigs' symmetric A/B pairing — no time dimension, no
  // price-matching requirement between the two offers. Storage/cross-device sync only —
  // deliberately no website UI reads/writes this table. See the Android repo's
  // OfferFallbackConfigEntity for the full design.
  offerFallbackConfigs: defineTable({
    userId: v.string(),
    isEnabled: v.boolean(),
    mainKind: v.union(v.literal("NORMAL"), v.literal("PATTERN")),
    mainBundleId: v.string(),
    secondaryKind: v.union(v.literal("NORMAL"), v.literal("PATTERN")),
    secondaryBundleId: v.string(),
  }).index("by_user", ["userId"]),

  // Repeat Purchase Top-up: pairs an offer a customer already bought today with the bigger offer
  // they get by adding money. Storage/cross-device sync only, no website UI. Held payments stay on
  // the phone and are not stored here.
  repeatTopupPairs: defineTable({
    userId: v.string(),
    mainBundleId: v.string(),
    mainOfferName: v.string(),
    mainPrice: v.number(),
    pairedBundleId: v.string(),
    pairedOfferName: v.string(),
    pairedPrice: v.number(),
  }).index("by_user", ["userId"]),

  repeatTopupSettings: defineTable({
    userId: v.string(),
    isEnabled: v.boolean(),
  }).index("by_user", ["userId"]),

  // Store-only offers, created from the app's Store screen. Deliberately separate from `bundles`
  // above: never shown in the app's Offers screen, never matched by auto-buy — only ever displayed
  // on the owner's storefront. Post-payment fulfillment for these isn't built yet (bridged to
  // another device, planned separately) — see project_custom_store_offers memory.
  customOffers: defineTable({
    userId: v.string(), // the store owner; one store per user, so this alone scopes "which store"
    offerName: v.string(),
    offerType: v.union(
      v.literal("Data"),
      v.literal("SMS"),
      v.literal("Minutes")
    ),
    price: v.number(),
    status: v.union(v.literal("available"), v.literal("disabled")),
  }).index("by_user", ["userId"]),

  // Per-bundle USSD menu-navigation recipe for pattern/smart offers. One row per step.
  // Mirrors the app's local pattern_offer_steps Room table so a bundle's recipe survives
  // the user clearing the app's local data.
  patternOfferSteps: defineTable({
    bundleId: v.string(),
    userId: v.string(),
    stepIndex: v.number(),
    inputKey: v.string(),
    inputValue: v.string(),
    pattern: v.optional(v.string()),
    type: v.optional(v.string()),
    inputMode: v.optional(v.string()),
  }).index("by_bundleId", ["bundleId"])
    .index("by_user", ["userId"]),

  subscription_price: defineTable({
    price: v.number(),
    paymentMethod: v.string(),
    paymentAccount: v.string(),
  }),

  mpesa_transactions: defineTable({
    merchantRequestID: v.string(),
    checkoutRequestID: v.string(),
    resultCode: v.number(),
    resultDesc: v.string(),
    phoneNumber: v.string(),
    accountReference: v.string(),
    transactionDesc: v.string(),
    paymentMethod: v.string(),
    paymentAccount: v.string(),
    amount: v.optional(v.number()),
    mpesaReceiptNumber: v.optional(v.string()),
    paymentFor: v.union(v.literal("STORE"), v.literal("SUBSCRIPTION"), v.literal("TOKEN_BUNDLE"), v.literal("SMS_WALLET")),
    subscriptionEnds: v.optional(v.number()), // ADD THIS
    userId: v.optional(v.string()), // ADD THIS
    verified: v.optional(v.boolean()),
    // TOKEN_BUNDLE only — which bundle to credit once M-Pesa confirms. Looked up live at credit
    // time (not snapshotted) — a bundle edited/deleted mid-payment is an accepted rare edge case,
    // not guarded against. See project_token_subscription_feature.
    tokenBundleId: v.optional(v.id("tokenBundles")),
  })
    .index("by_checkoutRequestID", ["checkoutRequestID"])
    .index("by_paymentAccount", ["paymentAccount"])
    .index("by_phoneNumber", ["phoneNumber"]),

  // Admin-managed catalog of purchasable token packages (e.g. "300 USSD Requests" / KES 50 / 300
  // tokens) — a user can only buy one of these exact bundles, never a custom amount. See
  // project_token_subscription_feature.
  tokenBundles: defineTable({
    name: v.string(),
    price: v.number(),
    tokens: v.number(),
    description: v.optional(v.string()),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_active", ["isActive"]),

  sms: defineTable({
    smsContent: v.string(),
    smsReciepient: v.string(),
    userId: v.string(),
    service: v.union(
      v.literal("USSD"),
      v.literal("SCHEDULER"),
      v.literal("STORE"),
      v.literal("NOTIFICATION")
    ),
    status: v.optional(v.string()),
    timeTaken: v.optional(v.string()),
    messageId: v.optional(v.string()),
    timeStamp: v.optional(v.string()),
  })
    .index("by_userId", ["userId"])
    .index("by_messageId", ["messageId"]),

  scheduled_events: defineTable({
    ussdCode: v.string(),
    userId: v.string(),
    repeatDays: v.optional(v.number()),
    status: v.union(
      v.literal("PENDING"),
      v.literal("SUCCESS"),
      v.literal("ERRORED"),
      v.literal("CANCELLED"),
      v.literal("QUEUED"),
      v.literal("EXECUTED"),
      v.literal("FAILED")
    ),
    unscheduled: v.boolean(),
    scheduledTimeStamp: v.number(),
    repeatDaily: v.boolean(),
    messageId: v.optional(v.string()),
    localId: v.optional(v.string()),
    offerId: v.optional(v.string()),
    offerName: v.optional(v.string()),
    offerDuration: v.optional(v.string()),
    offerPrice: v.optional(v.number()),
    offerNum: v.optional(v.string()),
    dialingSim: v.optional(v.string()),
    isMultiSession: v.optional(v.boolean()),
    isSimpleUSSD: v.optional(v.boolean()),
    responseValidatorText: v.optional(v.string()),
    source: v.optional(v.string()),
  })
    .index("by_userId", ["userId"])
    .index("by_messageId", ["messageId"])
    .index("by_localId", ["localId", "userId"])
    .index("by_userId_scheduledTimeStamp", ["userId", "scheduledTimeStamp"]),

  stores: defineTable({
    storeName: v.string(),
    storeOwnerId: v.string(),
    status: v.union(
      v.literal("available"),
      v.literal("disabled"),
      v.literal("maintenance")
    ),
    statusDescription: v.string(),
    paymentAccount: v.string(),
    paymentMethod: v.union(v.literal("TILL"), v.literal("PAYBILL")),
  })
    .index("by_user", ["storeOwnerId"])
    .index("by_storeName", ["storeName"]),

  notifications: defineTable({
    notification_id: v.string(),
    notificationIsRead: v.boolean(),
    notificationBody: v.string(),
  }).index("by_notification_id", ["notification_id"]),

  blacklist: defineTable({
    phoneNumber: v.string(),
    userId: v.string(),
    createdAt: v.optional(v.number()),
  })
    .index("by_phoneNumber", ["phoneNumber"])
    .index("by_userId", ["userId"]),

  otps: defineTable({
    phoneNumber: v.string(),
    userId: v.string(),
    otpCode: v.number(),
    isVerified: v.boolean(),
    expiresAt: v.optional(v.number()),
  })
    .index("by_phoneNumber", ["phoneNumber"])
    .index("by_otp_code", ["otpCode"])
    .index("by_userId", ["userId"]),

  // Cooldown timers table to store OTP request cooldowns
  cooldownTimers: defineTable({
    userId: v.string(),
    expiresAt: v.number(),
  }).index("by_userId", ["userId"]),

  system: defineTable({
    hasUpdate: v.boolean(),
    userId: v.string(),
  }).index("by_userId", ["userId"]),

  transactions: defineTable({
    storeId: v.string(),
    checkoutRequestID: v.optional(v.string()),
    messadeId: v.optional(v.string()),
    storeOwnerId: v.string(),
    bundlesID: v.string(),
    bundlesPrice: v.number(),
    payingNumber: v.string(),
    receivingNumber: v.string(),
    paymentMethod: v.string(),
    paymentAccount: v.string(),
    paymentStatus: v.optional(
      v.union(
        v.literal("PENDING"),
        v.literal("CANCELLED"),
        v.literal("TIMEDOUT"),
        v.literal("CONFIRMED"),
        v.literal("ERRORED")
      )
    ),
    skipId: v.optional(v.id("pendingSkips")),
  })
    .index("by_recieving_number_id", ["receivingNumber"])
    .index("by_paying_number_id", ["payingNumber"])
    .index("by_bundles_id", ["bundlesID"])
    .index("by_checkoutrequest_id", ["checkoutRequestID"])
    .index("by_store_owner_id", ["storeOwnerId"]),

  // Store-purchase SKIP signal, delivered to the store owner's device over the live
  // Convex push instead of an SMS — see payBundle in actions/transactions.ts.
  pendingSkips: defineTable({
    userId: v.string(), // store owner's user id
    phoneNumber: v.string(), // paying number the app should skip on next M-Pesa SMS
    status: v.union(
      v.literal("pending"),
      v.literal("acknowledged"),
      v.literal("released")
    ),
    createdAt: v.number(),
    acknowledgedAt: v.optional(v.number()),
  })
    .index("by_userId_status", ["userId", "status"]),

  // Transaction deletion signal, delivered to the app over the live Convex push (same
  // mechanism as pendingSkips) so the app's local mirror stays in sync with deletions it
  // didn't itself perform. For sms/dialer/scheduled, only created from the website's own
  // delete handlers — app-initiated deletes for those already sync to Convex directly and
  // never produce a signal. For bridge, only created by the scheduled cleanup cron — the
  // app's own manual delete never signals (single device per account, app already cleans up
  // its own local copy in the same call).
  pendingDeletions: defineTable({
    userId: v.string(),
    type: v.union(v.literal("sms"), v.literal("dialer"), v.literal("scheduled"), v.literal("bridge")),
    convexId: v.string(), // the deleted document's _id, as a string
    status: v.union(
      v.literal("pending"),
      v.literal("acknowledged")
    ),
    createdAt: v.number(),
    acknowledgedAt: v.optional(v.number()),
  })
    .index("by_userId_status", ["userId", "status"]),

  mpesaMessages: defineTable({
  name: v.string(),
  amount: v.float64(),//amount: v.number(),
  phoneNumber: v.string(),
  senderId: v.string(),
  time: v.float64(),//time: v.number(),
  userId: v.string(),
  transactionId: v.optional(v.string()),
  processed: v.optional(v.union(
    v.literal("pending"),
    v.literal("successful"),
    v.literal("failed"),
    v.literal("not-viable"),
    v.literal("disabled"),
    v.literal("bridged")
  )),
  fullMessage: v.optional(v.string()),
  processResponse: v.optional(v.string()),
  offerName: v.optional(v.string()),
  processedUSSD: v.optional(v.string()),
  verified: v.optional(v.boolean()),
  mpesaDate: v.optional(v.float64()),
  source: v.optional(v.string()),
  androidProcessed: v.optional(v.boolean()),
  webRetryRequested: v.optional(v.boolean()),
  scheduledRetryAt: v.optional(v.float64()),
  })
    .index("by_user_id", ["userId"])
    .index("by_phone_number", ["phoneNumber"])
    .index("by_sender_id", ["senderId"])
    .index("by_time", ["time"])
    .index("by_processed", ["processed"])
    .index("by_user_id_time", ["userId", "time"])
    .index("by_user_processed_time", ["userId", "processed", "time"])
    .index("by_source_androidProcessed", ["source", "androidProcessed"])
    .index("by_user_transaction", ["userId", "transactionId"])
    .index("by_user_webRetry", ["userId", "webRetryRequested"])
    // Full-text search for the Transactions page search box — hits the WHOLE table (not just
    // loaded pages) without a scan. One searchField per index, so name/phone/txId each get one.
    .searchIndex("search_name", { searchField: "name", filterFields: ["userId"] })
    .searchIndex("search_phone", { searchField: "phoneNumber", filterFields: ["userId"] })
    .searchIndex("search_txid", { searchField: "transactionId", filterFields: ["userId"] }),

  // One row per user per day they sent at least one M-Pesa message — lets
  // getDistinctUserCountForToday answer "how many distinct users today" by reading this small,
  // presence-only table instead of collect()-ing every message row for the whole day (that
  // used to work but started exceeding Convex's 16MB single-execution read limit as daily
  // message volume grew — 2026-09-01, [[project_distinct_users_today_endpoint]]). Written by
  // markUserActiveToday (mpesaMessages.ts), called from createMpesaMessage/createStoreMpesaMessage.
  // A rare double-insert race for the same user+day (harmless — just a duplicate presence row,
  // deduped via Set when read) is acceptable; no queue/cron needed unlike the bridge fix, since
  // nothing here is a shared counter being incremented.
  activeUsersToday: defineTable({
    userId: v.string(),
    dayStart: v.number(),
  })
    .index("by_user_day", ["userId", "dayStart"])
    .index("by_day", ["dayStart"]),

  userSenderRelations: defineTable({
    userId: v.string(),
    senderId: v.string(),
    lastUpdateTimeStamp: v.float64()
  })
    .index("by_user_id", ["userId"])
    .index("by_sender_id", ["senderId"])
    .index("by_user_sender", ["userId", "senderId"])
    .index("by_timestamp", ["lastUpdateTimeStamp"]),


  promoCodes: defineTable({
     promoCode: v.string(), 
     validDays: v.number(), 
     endDate: v.number(), 
     createdAt: v.number(),
     isActive: v.boolean(), 
     description: v.optional(v.string()), 
     maxUsages: v.optional(v.number()), 
     currentUsages: v.optional(v.number()),
  })
    .index("by_code", ["promoCode"])
    .index("by_active", ["isActive"])
    .index("by_end_date", ["endDate"]),

  promoUsers: defineTable({
     userId: v.string(),
     promoCode: v.string(),
     usedAt: v.number(),
     subscriptionExtended: v.number(), 
     subscriptionEnds: v.number(), 
  })
    .index("by_user", ["userId"])
    .index("by_code", ["promoCode"])
    .index("by_user_and_code", ["userId", "promoCode"]),

  airtimeTransactions: defineTable({
     userId: v.string(),
     phoneNumber: v.string(),
     recipientNumber: v.string(), // 0743020413
     amount: v.number(),
     transactionDate: v.number(), 
     ussdCode: v.string(),
     ussdResponse: v.string(), 
     parsedAmount: v.optional(v.number()), 
     parsedRecipient: v.optional(v.string()), 
     status: v.union(v.literal("PENDING"), v.literal("SUCCESS"), v.literal("FAILED")),
     // Optional as of Token Subscription — a token-bundle airtime purchase has no meaningful
     // days/end-date, only tokenBundleId below is set. Days-purchase callers still always pass
     // these three exactly as before. See project_token_subscription_feature.
     subscriptionEnds: v.optional(v.number()),
     subscriptionDays: v.optional(v.number()),
     paidDays: v.optional(v.number()),
     promoDays: v.optional(v.number()),
     promoCode: v.optional(v.string()),
     failureReason: v.optional(v.string()),
     simSlot: v.string(),
     tokenBundleId: v.optional(v.id("tokenBundles")),
})
     .index("by_user", ["userId"])
     .index("by_status", ["status"])
     .index("by_date", ["transactionDate"])
     .index("by_user_and_status", ["userId", "status"]),


   deviceSessions: defineTable({
    phoneNumber: v.string(),       
    deviceId: v.string(),       
    deviceModel: v.string(),  
    userId: v.string(),        
    loginTimestamp: v.number(),     
    lastActiveTimestamp: v.number(), 
    isActive: v.boolean(),     
  })
    .index("by_phone", ["phoneNumber"])   
    .index("by_device", ["deviceId"])     
    .index("by_userId", ["userId"]),


  bridgeOffers: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),
    name: v.string(),
    type: v.union(v.literal("Data"), v.literal("SMS"), v.literal("Minutes")),
    price: v.number(),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_phone", ["phoneNumber"])
    .index("by_price", ["userId", "price"]),  

  bridgeDevices: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),           // Owner/Sender phone number
    deviceName: v.string(),
    devicePhoneNumber: v.string(),     // Receiver device phone number
    selectedOfferIds: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_phone", ["phoneNumber"]),  

  bridgeWhitelist: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),           // Receiver phone number (owner)
    whitelistedNumber: v.string(),     // Sender phone number (allowed)
    createdAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_receiver", ["phoneNumber"])
    .index("by_whitelist", ["phoneNumber", "whitelistedNumber"]),  

  bridgeTransactions: defineTable({
    id: v.string(),
    userId: v.string(),
    phoneNumber: v.string(),
    deviceId: v.string(),
    offerId: v.string(),
    status: v.union(v.literal("Success"), v.literal("Failed"), v.literal("Pending")),
    smsContent: v.optional(v.string()),
    executedAt: v.optional(v.number()),
    createdAt: v.number()
  })
    .index("by_device", ["deviceId"])
    .index("by_user", ["userId"])
    .index("by_status", ["userId", "status"]),

  totalCommission: defineTable({
    day: v.number(), // Timestamp for the day (e.g., start of day)
    userId: v.string(),
    totalCommissionAmount: v.number(),
    totalAirtimeUsed: v.optional(v.number()),
  })
    .index("by_user_id", ["userId"])
    .index("by_day", ["day"])
    .index("by_user_and_day", ["userId", "day"]),

  onlineBridgeOffers: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),
    name: v.string(),
    type: v.union(v.literal("Data"), v.literal("SMS"), v.literal("Minutes")),
    price: v.number(),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_phone", ["phoneNumber"])
    .index("by_price", ["userId", "price"]),

  onlineBridgeDevices: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),           // Owner/Sender phone number
    deviceName: v.string(),
    devicePhoneNumber: v.string(),     // Receiver device phone number
    selectedOfferIds: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_phone", ["phoneNumber"]),

  // Pairs two onlineBridgeOffers sharing a price with daily time windows (or just one, on/off in
  // its own window) so a chosen set of onlineBridgeDevices auto-switch which offer they're
  // eligible for, by time of day. Local-write-driven from the app (self-heal, no alarms) — this
  // table only exists so the config itself survives a reinstall / shows up on another device
  // logged into the same account. No website UI reads/writes this.
  onlineBridgeTimeConfigs: defineTable({
    userId: v.string(),
    price: v.number(),
    isEnabled: v.boolean(),
    variantAOfferId: v.string(),
    variantAStartTime: v.string(),
    variantAEndTime: v.string(),
    variantBOfferId: v.optional(v.string()), // absent/undefined = single-offer mode
    variantBStartTime: v.string(),
    variantBEndTime: v.string(),
    deviceIds: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number()
  })
    .index("by_user", ["userId"]),

  onlineBridgeWhitelist: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),           // Receiver phone number (owner)
    whitelistedNumber: v.string(),     // Sender phone number (allowed)
    createdAt: v.number()
  })
    .index("by_user", ["userId"])
    .index("by_receiver", ["phoneNumber"])
    .index("by_whitelist", ["phoneNumber", "whitelistedNumber"]),  

  onlineBridgeTransactions: defineTable({
    userId: v.string(),
    senderPhoneNumber: v.string(),
    receiverPhoneNumber: v.string(),
    deviceId: v.string(),
    offerId: v.string(),
    amount: v.float64(),
    smsContent: v.string(),
    ussdCode: v.optional(v.string()),
    status: v.string(), // "Pending", "Executing", "Success", "Failed", "Rejected"
    result: v.optional(v.string()),
    executedAt: v.optional(v.float64()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
    isDeleted: v.boolean(),
    // "sms" (real M-Pesa message) vs "store" (store/custom-offer sale, no real SMS — smsContent
    // instead holds "payingNumber|receivingNumber|transactionId"). Optional/absent on rows created
    // before this field existed; the app treats absent as "sms". See project_custom_store_offers.
    source: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_deleted", ["userId", "isDeleted"])
    .index("by_sender", ["senderPhoneNumber"])
    .index("by_receiver", ["receiverPhoneNumber"])
    .index("by_receiver_and_status", ["receiverPhoneNumber", "status"])
    .index("by_status", ["status"])
    .index("by_user_and_status", ["userId", "status"])
    .index("by_device", ["deviceId"])
    // Heals orphaned sender rows: match a phone's stuck local copy to its real server doc by the
    // (unique) M-Pesa message text when the ids differ. Bounded, exact lookup — no history scan.
    .index("by_user_and_sms", ["userId", "smsContent"])
    // Bounded per-user time lookup — used by getOnlineBridgeTransactionStatusCounts to precisely
    // count just the partial "reset day" itself (see onlineBridgeDailyCounts below for everything
    // else), without ever scanning this user's whole history.
    .index("by_user_and_createdat", ["userId", "createdAt"])
    // Global time lookup (no userId) — used by the deleteOldOnlineBridgeTransactions cron to find
    // transactions older than the cutoff across ALL users, same shape as mpesaMessages' by_time.
    .index("by_createdat", ["createdAt"]),

  // Running daily tallies of bridge-transaction outcomes per user — lets
  // getOnlineBridgeTransactionStatusCounts answer "all-time" or "since a reset point" by summing a
  // handful of small day-rows instead of scanning the whole (potentially 25,000+ row) transactions
  // table. Kept in sync by a small delta nudge at every place a transaction is created, has its
  // status change, or gets deleted (see applyOnlineBridgeDailyDelta in onlineBridge.ts) — including
  // the cleanup cron. successful/failed/pending mirror the same status grouping the old query used
  // (failed = Failed+Rejected, pending = Pending+Executing).
  onlineBridgeDailyCounts: defineTable({
    userId: v.string(),
    dayStart: v.number(),
    successful: v.number(),
    failed: v.number(),
    pending: v.number(),
  })
    .index("by_user_day", ["userId", "dayStart"]),

  // Write-ahead queue for onlineBridgeDailyCounts deltas — every create/status-change/delete
  // inserts here instead of patching the daily row directly. Inserts never collide with each
  // other (unlike patches to a shared row), so this absorbs unlimited concurrent bridge activity
  // with zero OCC contention. A cron (drainOnlineBridgeDeltaQueue, every 5s) is the ONLY thing
  // that ever writes to onlineBridgeDailyCounts, aggregating all pending rows per user+day into
  // one patch each — see 2026-09-01 freeze investigation, [[project_onlinebridge_dailycounts_occ_storm]].
  onlineBridgeDeltaQueue: defineTable({
    userId: v.string(),
    dayStart: v.number(),
    successfulDelta: v.number(),
    failedDelta: v.number(),
    pendingDelta: v.number(),
  }),

  serviceStatus: defineTable({
    phoneNumber: v.string(),
    isServiceRunning: v.boolean(),
    lastUpdated: v.number(),
  })
   .index("by_phone", ["phoneNumber"]),

  emailTokens: defineTable({
    email: v.string(),
    userId: v.string(),
    token: v.number(),
    isVerified: v.boolean(),
    expiresAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_token", ["token"]),

  commissionByType: defineTable({
    userId: v.string(),
    day: v.number(),
    offerType: v.string(),
    commissionAmount: v.number(),
    salesCount: v.number(),
  })
    .index("by_user_id", ["userId"])
    .index("by_user_and_day", ["userId", "day"])
    .index("by_user_day_type", ["userId", "day", "offerType"]),

  autoSaverStats: defineTable({
    userId: v.string(),
    day: v.number(),
    savedCount: v.number(),
    skippedCount: v.number(),
  })
    .index("by_user_id", ["userId"])
    .index("by_user_and_day", ["userId", "day"]),

  deviceHeartbeats: defineTable({
    phoneNumber: v.string(),
    lastSeenTimestamp: v.number(),
    userId: v.string(),
    batteryLevel: v.optional(v.number()),
  })
   .index("by_phoneNumber", ["phoneNumber"])
   .index("by_userId", ["userId"]),

  onlineServiceStatus: defineTable({
    phoneNumber: v.string(),
    userId: v.string(),
    isServiceRunning: v.boolean(),
    updatedAt: v.number(),
  })
   .index("by_phoneNumber", ["phoneNumber"])
   .index("by_userId", ["userId"]), 

  ussdHistory: defineTable({
    userId: v.string(),
    ussdCode: v.string(),
    targetNumber: v.optional(v.string()),
    offerName: v.optional(v.string()),
    status: v.string(), // "Success","Failed","Timeout","Cancelled","Validation Failed","PENDING","EXECUTING"
    timeTaken: v.string(),
    timeStamp: v.string(),
    ussdResponse: v.optional(v.string()),
    source: v.optional(v.string()), // "android" | "web-dial"
    createdAt: v.number(),
    updatedAt: v.number(),
    // Execution params — set for web-dial records so Android knows how to run the USSD
    dialingSim: v.optional(v.string()),
    isMultiSession: v.optional(v.boolean()),
    isSimpleUSSD: v.optional(v.boolean()),
    responseValidatorText: v.optional(v.string()),
    // Bundle this web-dial came from — lets Android look up local pattern-offer steps
    bundleId: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_user_and_timestamp", ["userId", "timeStamp"])
    .index("by_user_and_status", ["userId", "status"])
    .index("by_composite_key", ["userId", "timeStamp", "ussdCode"])
    .index("by_user_source_status", ["userId", "source", "status"]),

  retryConfigs: defineTable({
    userId: v.string(),
    name: v.string(),
    timeoutSeconds: v.number(),
    autoRetryEnabled: v.boolean(),
    numberOfRetries: v.number(),
    retryIntervalMinutes: v.number(),
    selectedOffers: v.array(v.string()),
    autoRetryConnectionProblems: v.boolean(),
    updatedAt: v.number(), 
  })
    .index("by_user", ["userId"]),  
  
  ussdCodes: defineTable({
    airtimeUssdCode: v.string(),
    bongaUssdCode: v.string(),
    updatedAt: v.number(), 
  }),  

  userModeSettings: defineTable({
    userId: v.string(),
    isNormalMode: v.boolean(),
    isSimpleMode: v.boolean(),
    isAdvancedMode: v.boolean(),
    updatedAt: v.number(), 
  }).index("by_user", ["userId"]),

  appLogs: defineTable({
    userId: v.optional(v.string()),
    deviceModel: v.string(),
    deviceManufacturer: v.string(),
    androidVersion: v.string(),
    tag: v.string(),
    message: v.string(),
    level: v.string(), // "D", "I", "W", "E"
    timestamp: v.number(),
    sessionId: v.string(), // to group logs from same execution
  }).index("by_device", ["deviceManufacturer", "deviceModel"])
    .index("by_manufacturer_tag", ["deviceManufacturer", "tag", "timestamp"])
    .index("by_user", ["userId"])
    .index("by_session", ["sessionId"])
    .index("by_timestamp", ["timestamp"]),

  // Single-row table for health_check.sh's liveness probe (logsHealthCheck in appLogs.ts).
  // Always exactly 1 document, overwritten in place — never grows, never needs pruning.
  healthCheck: defineTable({
    timestamp: v.number(),
  }),

  fcmTokens: defineTable({
    userId: v.string(),
    deviceId: v.string(),
    token: v.string(),
    updatedAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_deviceId", ["deviceId"]),

  balanceRequests: defineTable({
    userId: v.string(),
    deviceId: v.string(),
    simSlot: v.optional(v.string()),
    status: v.union(v.literal("pending"), v.literal("completed"), v.literal("failed")),
    requestedAt: v.number(),
    completedAt: v.optional(v.number()),
    airtimeBalance: v.optional(v.string()),
    bongaPoints: v.optional(v.string()),
    expiryDate: v.optional(v.string()),
    error: v.optional(v.string()),
  })
    .index("by_userId", ["userId"]),

  autoTopupSettings: defineTable({
    userId: v.string(),
    isEnabled: v.boolean(),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  autoTopupWatch: defineTable({
    userId: v.string(),
    originalMessageId: v.string(),
    phoneNumber: v.string(),
    originalAmount: v.number(),
    originalBundleName: v.string(),
    failedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_user_phone", ["userId", "phoneNumber"]),

  autoTopupHistory: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),
    originalAmount: v.number(),
    topupAmount: v.number(),
    combinedAmount: v.number(),
    bundleDelivered: v.string(),
    completedAt: v.number(),
    createdAt: v.number(),
  }).index("by_userId", ["userId"]),

  bridgeAutoTopupSettings: defineTable({
    userId: v.string(),
    isEnabled: v.boolean(),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  bridgeAutoTopupWatch: defineTable({
    userId: v.string(),
    originalMessageId: v.string(),
    phoneNumber: v.string(),
    originalAmount: v.number(),
    reason: v.string(), // "UNAVAILABLE" | "DISABLED"
    failedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_user_phone", ["userId", "phoneNumber"]),

  bridgeAutoTopupHistory: defineTable({
    userId: v.string(),
    phoneNumber: v.string(),
    originalAmount: v.number(),
    topupAmount: v.number(),
    combinedAmount: v.number(),
    bridgeOfferName: v.string(),
    deviceName: v.string(),
    bridgedAt: v.number(),
    createdAt: v.number(),
  }).index("by_userId", ["userId"]),

  phoneProfiles: defineTable({
    ownerId: v.string(),      // Clerk Gmail userId — primary owner
    profileId: v.string(),    // unique data key used across all data tables
    phoneNumber: v.string(),  // the registered phone number
    displayName: v.optional(v.string()), // e.g. "Main", "Backup"
    additionalOwnerIds: v.optional(v.array(v.string())), // additional Gmail users who can access
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_phone", ["phoneNumber"])
    .index("by_profileId", ["profileId"]),

  appConfig: defineTable({
    minimumVersion: v.string(),
    updatedAt: v.number(),
    maintenanceMode: v.optional(v.boolean()),
    allowedPhones: v.optional(v.array(v.string())),
    allowedEmails: v.optional(v.array(v.string())),
  }),

  // Single row: the airtime partner shown in the app's Airtime tile.
  airtimePartner: defineTable({
    enabled: v.boolean(),
    name: v.string(),
    headline: v.string(),
    description: v.string(),
    phone: v.string(),
    buttonText: v.string(),
    link: v.string(),
    bannerStorageId: v.optional(v.id("_storage")),
    updatedAt: v.number(),
  }),

  messageDailyStats: defineTable({
    userId: v.string(),
    dayStart: v.number(),
    successful: v.number(),
    failed: v.number(),
    total: v.number(),
    offerCounts: v.any(),
  })
    .index("by_user_day", ["userId", "dayStart"]),

  serverPatternOffers: defineTable({
    name: v.string(),
    price: v.number(),
    ussdBaseCode: v.string(),
    offerType: v.string(),
    isActive: v.boolean(),
    createdAt: v.number(),
    createdBy: v.string(),
    steps: v.array(v.object({
      stepIndex: v.number(),
      inputKey: v.string(),
      inputValue: v.string(),
      pattern: v.optional(v.string()),
      type: v.string(),
      inputMode: v.string(),
    })),
  }).index("by_isActive", ["isActive"]),

  // Admin-written recipes for buying a bundle through the My Safaricom app (SafApp).
  serverSafAppOffers: defineTable({
    name: v.string(),
    price: v.number(),
    offerType: v.string(),
    isActive: v.boolean(),
    createdAt: v.number(),
    createdBy: v.string(),
    steps: v.array(v.object({
      stepIndex: v.number(),
      action: v.string(),
      target: v.optional(v.string()),
      button: v.optional(v.string()),
      value: v.optional(v.string()),
      timeoutMs: v.optional(v.number()),
    })),
  }).index("by_isActive", ["isActive"]),

  helpContent: defineTable({
    type: v.union(
      v.literal("heading"),
      v.literal("text"),
      v.literal("image"),
      v.literal("video")
    ),
    content: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    caption: v.optional(v.string()),
    order: v.number(),
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_order", ["order"]),

  // ─── Bulk SMS ──────────────────────────────────────────────────────────────
  // One row per user: current balance for the M-Bingwa built-in route.
  smsWallets: defineTable({
    userId: v.string(),
    balance: v.number(),
    // Total ever spent on texts (charges minus refunds). Deleting History never changes it.
    // Missing on wallets from before this field: worked out once from the wallet history.
    spent: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  // Every change to a wallet balance. Links to the batch or top-up that caused it.
  // Safeguard: at most one TOPUP row per topupId and one REFUND row per batchId.
  smsWalletLedger: defineTable({
    userId: v.string(),
    type: v.union(v.literal("TOPUP"), v.literal("DEBIT"), v.literal("REFUND")),
    amount: v.number(), // always positive; type says which way it moves
    balanceAfter: v.number(),
    batchId: v.optional(v.id("smsBatches")),
    topupId: v.optional(v.id("smsTopups")),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_topupId", ["topupId"])
    .index("by_batchId", ["batchId"]),

  // A wallet top-up asked for through M-Pesa. Credited only when PENDING -> PAID, once.
  smsTopups: defineTable({
    userId: v.string(),
    amount: v.number(),
    phoneNumber: v.string(),
    checkoutRequestID: v.optional(v.string()), // set once Safaricom accepts the PIN prompt
    merchantRequestID: v.optional(v.string()),
    status: v.union(
      v.literal("PENDING"),
      v.literal("PAID"),
      v.literal("FAILED"),
      v.literal("CANCELLED")
    ),
    mpesaReceiptNumber: v.optional(v.string()),
    resultDesc: v.optional(v.string()),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_checkoutRequestID", ["checkoutRequestID"])
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_status_and_createdAt", ["status", "createdAt"]),

  // One row per bulk send. Keeps its own running counts so History never counts message rows.
  // Kept forever; only the per-number rows in smsBatchMessages are deleted after 90 days.
  smsBatches: defineTable({
    userId: v.string(),
    requestId: v.string(), // made by the app; a repeat of the same id is ignored (no double send/charge)
    message: v.string(),
    // SYSTEM = admin Promo SMS, sent from the system account under the M-Bingwa sender ID.
    route: v.union(v.literal("BUILTIN"), v.literal("BYTEWAVE"), v.literal("TEXTSMS"), v.literal("SYSTEM")),
    recipients: v.number(),
    parts: v.number(),
    cost: v.optional(v.number()), // absent on the own-keys routes (provider bills the user)
    status: v.union(
      v.literal("QUEUED"),
      v.literal("SENDING"),
      v.literal("COMPLETED"),
      v.literal("NOT_SENT_REFUNDED") // whole batch never left our server; wallet charge put back
    ),
    delivered: v.number(),
    failed: v.number(),
    createdAt: v.number(),
    completedAt: v.optional(v.number()),
    notSent: v.optional(v.number()), // numbers we never handed to the SMS company (refunded)
    refunded: v.optional(v.number()), // KSh put back in the wallet for those numbers
    leaseUntil: v.optional(v.number()), // one sender at a time works on a batch
    leaseToken: v.optional(v.string()),
    // Campaign auto-replies sent as a sender-ID text. Hidden from the Bulk SMS History list and
    // cleaned up after 90 days. Absent on normal Bulk SMS batches.
    source: v.optional(v.union(v.literal("CAMPAIGN"), v.literal("PROMO"))),
  })
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_userId_and_source_and_createdAt", ["userId", "source", "createdAt"])
    .index("by_source_and_createdAt", ["source", "createdAt"])
    .index("by_userId_and_requestId", ["userId", "requestId"])
    .index("by_status", ["status"]),

  // One row per recipient in a batch. Deleted 90 days after createdAt.
  smsBatchMessages: defineTable({
    batchId: v.id("smsBatches"),
    userId: v.string(),
    phone: v.string(), // 2547XXXXXXXX / 2541XXXXXXXX, already cleaned on the phone
    status: v.union(
      v.literal("PENDING"),
      v.literal("SENT"),
      v.literal("DELIVERED"),
      v.literal("FAILED")
    ),
    failureReason: v.optional(v.string()),
    providerMessageId: v.optional(v.string()),
    // Promo SMS only: this number's own text (it carries their stop link), and which account sent it.
    text: v.optional(v.string()),
    system: v.optional(v.boolean()),
    attemptedAt: v.optional(v.number()), // set just before it is handed to the SMS company
    nextCheckAt: v.optional(v.number()), // when to next ask the SMS company if it was delivered
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_status_and_nextCheckAt", ["status", "nextCheckAt"])
    .index("by_batchId", ["batchId"])
    .index("by_batchId_and_status", ["batchId", "status"])
    .index("by_providerMessageId", ["providerMessageId"])
    .index("by_createdAt", ["createdAt"]),

  // One row per Promo SMS the admin sent (or test sent). The batch holds the sending results.
  promoSends: defineTable({
    requestId: v.string(),
    batchId: v.id("smsBatches"),
    message: v.string(),
    sentBy: v.string(),
    isTest: v.boolean(),
    recipientUserIds: v.array(v.id("users")), // kept to count who came back
    retriedAt: v.optional(v.number()), // its failed numbers were sent again
    retryOf: v.optional(v.id("promoSends")), // this send is that second attempt
    createdAt: v.number(),
  })
    .index("by_requestId", ["requestId"])
    .index("by_createdAt", ["createdAt"]),

  // A single row: the message the admins saved for next time.
  promoSettings: defineTable({
    savedMessage: v.string(),
    updatedAt: v.number(),
  }),

  // One row per number that was ever sent a promo. token = its stop link; stoppedAt = don't send.
  promoStops: defineTable({
    phone: v.string(),
    token: v.string(),
    stoppedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_phone", ["phone"])
    .index("by_token", ["token"])
    .index("by_stoppedAt", ["stoppedAt"]),

  // A user's own SMS provider account (Bytewave / TextSMS). The app only ever sees maskedKey.
  smsProviders: defineTable({
    userId: v.string(),
    provider: v.union(v.literal("BYTEWAVE"), v.literal("TEXTSMS")),
    encryptedCredentials: v.string(), // all keys as one encrypted blob; never sent back to the app
    maskedKey: v.string(),
    senderId: v.string(),
    testPassed: v.boolean(),
    isActive: v.boolean(), // the route the user sends through when "My own API keys" is chosen
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_and_provider", ["userId", "provider"]),

});

