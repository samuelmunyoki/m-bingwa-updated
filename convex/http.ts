import { httpRouter } from "convex/server";
import {
  httpGetHome,
  postSMSCallback,
  postStKPushCallback,
} from "./http_handlers";
import { getAllBundles, createBundle, deleteBundle, downloadUserData, updateBundle, toggleBundleStatus,
  getCustomOffers, createCustomOffer, updateCustomOffer, deleteCustomOffer, toggleCustomOfferStatus,
  verifyOtpCode, getAllUsers, getStoreOwnerTransactions, createStoreOwnerTransaction, updateStoreOwnerTransaction,
  deleteAllStoreOwnerTransactions, getStoreOwnerTransactionCount, createStore, getStoreByStoreName, updateStore, deleteStore,
  getStoreByUserId, createUserIfNotExists, getUserIdByPhone, getUserByPhoneNormalized, createMpesaMessage,
  getMpesaMessagesByUserId, updateMpesaMessage, updateMpesaMessageProcessedStatus, getSubscriptionPrice,
  updateSubscription, getUserSubscription, getUserSubscriptionByPhone, handleSubscriptionOptions,
  createScheduledEvent, getScheduledEvents, updateScheduledEvent, getPendingScheduledEvents, getScheduledEventsByMessageID,
  updateEventStatus, checkScheduledEvents, deleteScheduledEvent,
  createOrUpdateUserSenderRelation, getUserSenderRelationsByUserId,deleteMpesaMessage,
  updateLastUpdateTimeStamp, deleteUserSenderRelation, deleteAllMpesaMessages, deleteMpesaMessagesByPhoneNumber,
  migrateMpesaMessages, 
  createPromoCode,
  recordPromoCodeUsage,
  validatePromoCode,
  getAllPromoCodes,
  getPromoCodeByCode,
  getPromoCodeStats,
  applyPromoCodeStandalone,
  createAirtimeTransaction,
  getUserAirtimeTransactions,
  handlePromoCodeOptions,
  registerDeviceSession,
  validateDeviceSession,
  logoutDevice,
  clearDeviceSession,
  createBridgeOffer,
  getBridgeOffers,
  updateBridgeOffer,
  deleteBridgeOffer,
  createBridgeDevice,
  getBridgeDevices,
  updateBridgeDevice,
  updateDeviceOffers,
  deleteBridgeDevice,
  addToWhitelist,
  getWhitelist,
  isWhitelisted,
  removeFromWhitelist,
  createBridgeTransaction,
  getBridgeTransactions,
  updateTransactionStatus,
  getTransactionStatusCounts,
  deleteBridgeTransaction,
  deleteAllTransactionsForDevice,
  createOnlineBridgeOffer,
  getOnlineBridgeOffers,
  updateOnlineBridgeOffer,
  deleteOnlineBridgeOffer,
  createOnlineBridgeDevice,
  getOnlineBridgeDevices,
  updateOnlineBridgeDevice,
  updateOnlineDeviceOffers,
  deleteOnlineBridgeDevice,
  createOnlineBridgeTimeConfig,
  getOnlineBridgeTimeConfigs,
  updateOnlineBridgeTimeConfig,
  deleteOnlineBridgeTimeConfig,
  addToOnlineWhitelist,
  getOnlineWhitelist,
  isOnlineWhitelisted,
  removeFromOnlineWhitelist,
  handleAirtimeTransactionOptions,
  getTotalCommission,
  getTotalCommissionByUser,
  getTotalCommissionByUserRange,
  getTotalCommissionByDay,
  upsertTotalCommission,
  incrementTotalCommission,
  deleteTotalCommission,
  createOnlineBridgeTransaction,
  getOnlineBridgeTransactions,
  getOnlineBridgeTransactionsByDevice,
  getOnlineBridgeTransactionsByIds,
  getOnlineBridgeTransactionsBySmsContents,
  getPendingOnlineBridgeTransactions,
  updateOnlineBridgeTransactionStatus,
  deleteOnlineBridgeTransaction,
  getOnlineBridgeTransactionStats,
  cleanupStaleExecutingTransactions,
  updateServiceStatus,
  getServiceStatus,
  getMultipleServiceStatuses,
  updateDeviceHeartbeat,
  updateHeartbeatAndValidateSession,
  getBatchDeviceOnlineStatus,
  setDeviceHeartbeatTestHandler,
  updateOnlineServiceStatus,
  getOnlineServiceStatus,
  getOnlineBatchServiceStatus,
  batchCreateOnlineBridgeTransactions,
  batchUpdateOnlineBridgeTransactionStatuses,
  getPhoneByUserId,
  clearUserSubscriptionHttp,
  deleteUserByPhoneHttp,
  createUSSDHistory,
  getUSSDHistory,
  getAvailableStatuses,
  deleteUSSDHistory,
  clearUSSDHistory,
  getPendingWebDials,
  markWebDialExecuting,
  updateWebDialStatus,
  getAllRetryConfigs,
  createRetryConfig,
  updateRetryConfig,
  deleteRetryConfig,
  getUssdCodesHttp,
  updateUssdCodesHttp,
  getModeSettings,
  updateModeSettings,
  insertLogsHttp,
  getLogsHttp,
  deleteLogsHandler,
  logsHealthCheckHttp,
  clearAllDataHandler,
  setAdminByEmailHttp,
  updateUserProfile,
  checkPhoneAvailabilityHttp,
  changePhoneNumberHttp,
  sendPhoneOtpHttp,
  sendEmailTokenHttp,
  verifyEmailTokenHttp,
  getUserByEmailHttp,
  ensureClerkUser,
  upsertCommissionByTypeHttp,
  upsertAutoSaverStatsHttp,
  registerWebSessionHttp,
  registerFcmTokenHttp,
  getFcmTokenHttp,
  submitBalanceResultHttp,
  getBlacklistHttp,
  addToBlacklistHttp,
  removeFromBlacklistHttp,
  getPendingSkipsHttp,
  acknowledgeSkipHttp,
  getPendingDeletionsHttp,
  acknowledgeDeletionHttp,
  acknowledgeDeletionsHttp,
  getPendingStoreMpesaMessagesHttp,
  markStoreMessageAndroidProcessedHttp,
  getPendingWebRetriesHttp,
  getPendingMpesaForReconcileHttp,
  deleteOldPendingMessagesHttp,
  clearWebRetryFlagHttp,
  upsertAutoTopupSettingsHttp,
  upsertAutoTopupWatchHttp,
  deleteAutoTopupWatchHttp,
  insertAutoTopupHistoryHttp,
  upsertBridgeAutoTopupSettingsHttp,
  upsertBridgeAutoTopupWatchHttp,
  deleteBridgeAutoTopupWatchHttp,
  insertBridgeAutoTopupHistoryHttp,
  getOrCreatePhoneProfileHttp,
  getPhoneProfileByPhone,
  getServerPatternOffersHttp,
  getServerSafAppOffersHttp,
  setSafAppSwitchHttp,
  setBundleRetrySettingsHttp,
  getTransactionCountsHttp,
  getDistinctUserCountTodayHttp,
  getAppConfigHttp,
  checkAccessHttp,
  getAutoScheduledMessagesHttp,
  getMpesaMessageByTransactionIdHttp,
  getTodayPendingMessagesHttp,
  migrateUserMessageStatsHttp,
  migrateOnlineBridgeDailyCountsHttp,
  getOfferTimeConfigs,
  createOfferTimeConfig,
  updateOfferTimeConfig,
  deleteOfferTimeConfig,
  getOfferFallbackConfigs,
  createOfferFallbackConfig,
  updateOfferFallbackConfig,
  deleteOfferFallbackConfig,
  getRepeatTopup,
  createRepeatTopupPair,
  updateRepeatTopupPair,
  deleteRepeatTopupPair,
  setRepeatTopupEnabled,
  getTokenBundles,
  consumeToken,
  startSmsTopup,
  getSmsTopupStatus,
  getSmsWallet,
  sendSmsBatch,
  getSmsBatchStatus,
  cancelSmsBatch,
  deleteSmsBatch,
  listSmsBatches,
  getSmsBatchDetail,
  connectSmsProvider,
  listSmsProviders,
  useSmsProvider,
  disconnectSmsProvider,
} from "./mobile/http/handlers";

const http = httpRouter();

http.route({
  pathPrefix: "/home/",
  method: "GET",
  handler: httpGetHome,
});

http.route({
  pathPrefix: "/api/download-user-data/",
  method: "GET",
  handler: downloadUserData,
});

http.route({
  pathPrefix: "/api/verify-otp/",
  method: "POST",
  handler: verifyOtpCode,
});

// API Route to get all bundles
http.route({
  pathPrefix: "/api/bundles/",
  method: "GET",
  handler: getAllBundles,
});

// API Route to delete a bundle
http.route({
  pathPrefix: "/api/bundles/delete/",
  method: "DELETE",
  handler: deleteBundle,
});

// API Route to create a bundle
http.route({
  pathPrefix: "/api/bundles/create/",
  method: "POST",
  handler: createBundle,
});

//API Route to update a bundle
http.route({
  pathPrefix: "/api/bundles/update/",
  method: "PATCH",
  handler: updateBundle,
});

//API route to toggle bundle active status
http.route({
  pathPrefix: "/api/bundles/toggleBundleStatus/",
  method: "PATCH",
  handler: toggleBundleStatus,
});

// Offer Time Configs — storage/cross-device sync only, no website UI. See
// project_offer_time_config_feature memory (Android repo) / plan "enumerated-splashing-wadler".
http.route({
  pathPrefix: "/api/offer-time-configs/",
  method: "GET",
  handler: getOfferTimeConfigs,
});

http.route({
  pathPrefix: "/api/offer-time-configs/create/",
  method: "POST",
  handler: createOfferTimeConfig,
});

http.route({
  pathPrefix: "/api/offer-time-configs/update/",
  method: "PATCH",
  handler: updateOfferTimeConfig,
});

http.route({
  pathPrefix: "/api/offer-time-configs/delete/",
  method: "DELETE",
  handler: deleteOfferTimeConfig,
});

// Offer Fallback Configs — storage/cross-device sync only, no website UI. See the Android repo's
// OfferFallbackConfigEntity for the full design.
http.route({
  pathPrefix: "/api/offer-fallback-configs/",
  method: "GET",
  handler: getOfferFallbackConfigs,
});

http.route({
  pathPrefix: "/api/offer-fallback-configs/create/",
  method: "POST",
  handler: createOfferFallbackConfig,
});

http.route({
  pathPrefix: "/api/offer-fallback-configs/update/",
  method: "PATCH",
  handler: updateOfferFallbackConfig,
});

http.route({
  pathPrefix: "/api/offer-fallback-configs/delete/",
  method: "DELETE",
  handler: deleteOfferFallbackConfig,
});

// Repeat Purchase Top-up — storage/cross-device sync only, no website UI.
http.route({
  pathPrefix: "/api/repeat-topup/",
  method: "GET",
  handler: getRepeatTopup,
});

http.route({
  pathPrefix: "/api/repeat-topup/create/",
  method: "POST",
  handler: createRepeatTopupPair,
});

http.route({
  pathPrefix: "/api/repeat-topup/update/",
  method: "PATCH",
  handler: updateRepeatTopupPair,
});

http.route({
  pathPrefix: "/api/repeat-topup/delete/",
  method: "DELETE",
  handler: deleteRepeatTopupPair,
});

http.route({
  pathPrefix: "/api/repeat-topup/enabled/",
  method: "POST",
  handler: setRepeatTopupEnabled,
});

// API Route to get a store owner's custom offers
http.route({
  pathPrefix: "/api/custom-offers/",
  method: "GET",
  handler: getCustomOffers,
});

// API Route to create a custom offer
http.route({
  pathPrefix: "/api/custom-offers/create/",
  method: "POST",
  handler: createCustomOffer,
});

// API Route to update a custom offer
http.route({
  pathPrefix: "/api/custom-offers/update/",
  method: "PATCH",
  handler: updateCustomOffer,
});

// API Route to delete a custom offer
http.route({
  pathPrefix: "/api/custom-offers/delete/",
  method: "DELETE",
  handler: deleteCustomOffer,
});

// API Route to toggle custom offer active status
http.route({
  pathPrefix: "/api/custom-offers/toggleCustomOfferStatus/",
  method: "PATCH",
  handler: toggleCustomOfferStatus,
});

// API Route to get all users
// Switched off 2026-12-31: open to anyone, no sign-in check.
// http.route({
//   pathPrefix: "/api/all-users/",
//   method: "GET",
//   handler: getAllUsers,
// });

// API Route to get store owner transactions
http.route({
  pathPrefix: "/api/store-owner-transactions/",
  method: "GET",
  handler: getStoreOwnerTransactions,
});

// API Route to create a store owner transaction
http.route({
  pathPrefix: "/api/store-owner-transactions/create/",
  method: "POST",
  handler: createStoreOwnerTransaction,
});

// API Route to update a store owner transaction
http.route({
  pathPrefix: "/api/store-owner-transactions/update/",
  method: "PATCH",
  handler: updateStoreOwnerTransaction,
});

// API Route to delete all store owner transactions by storeOwnerId
http.route({
  pathPrefix: "/api/store-owner-transactions/delete-all/",
  method: "DELETE",
  handler: deleteAllStoreOwnerTransactions,
});

// API Route to get store owner transaction count
http.route({
  pathPrefix: "/api/store-owner-transactions/count/",
  method: "GET",
  handler: getStoreOwnerTransactionCount,
});

//API Route to create a store
http.route({
  pathPrefix: "/api/stores/create/",
  method: "POST",
  handler: createStore,
});

//API Route to get store by store name
http.route({
  pathPrefix: "/api/stores/",
  method: "GET",
  handler: getStoreByStoreName,
});

//API Route to get store by user ID
http.route({
  pathPrefix: "/api/stores/user/",
  method: "GET",
  handler: getStoreByUserId,
});

//API Route to update a store
http.route({
  pathPrefix: "/api/stores/update/",
  method: "PATCH",
  handler: updateStore,
});

//API Route to delete a store
http.route({
  pathPrefix: "/api/stores/delete/",
  method: "DELETE",
  handler: deleteStore,
});

//API Route to create user if not exists
http.route({
  pathPrefix: "/api/users/create-if-not-exists/",
  method: "POST",
  handler: createUserIfNotExists,
});

//API Route to get user ID by phone number
http.route({
  pathPrefix: "/api/users/get-id-by-phone/",
  method: "GET",
  handler: getUserIdByPhone,
});

//API Route to get user by phone number (normalized - handles any phone format)
http.route({
  pathPrefix: "/api/users/get-by-phone/",
  method: "GET",
  handler: getUserByPhoneNormalized,
});

// API Route to create mpesa message
http.route({
  pathPrefix: "/api/mpesa-messages/create/",
  method: "POST",
  handler: createMpesaMessage,
});

// API Route to get mpesa messages by userId
http.route({
  pathPrefix: "/api/mpesa-messages/user/",
  method: "GET",
  handler: getMpesaMessagesByUserId,
});

// API Route to update mpesa message
http.route({
  pathPrefix: "/api/mpesa-messages/update/",
  method: "PATCH",
  handler: updateMpesaMessage,
});

// API Route to update mpesa message processed status
http.route({
  pathPrefix: "/api/mpesa-messages/update-processed/",
  method: "PATCH",
  handler: updateMpesaMessageProcessedStatus,
});

// API Route to delete mpesa message by ID
http.route({
  pathPrefix: "/api/mpesa-messages/delete/",
  method: "DELETE",
  handler: deleteMpesaMessage,
});

// API Route to delete all mpesa messages for a specific user
http.route({
  pathPrefix: "/api/mpesa-messages/delete-all/",
  method: "DELETE",
  handler: deleteAllMpesaMessages,
});

// API Route to delete all mpesa messages for a specific phone number
http.route({
  pathPrefix: "/api/mpesa-messages/delete-by-phone/",
  method: "DELETE",
  handler: deleteMpesaMessagesByPhoneNumber,
});

// API Route to run mpesa messages migration
http.route({
  pathPrefix: "/api/mpesa-messages/migrate/",
  method: "POST",
  handler: migrateMpesaMessages,
});

// Store transaction mpesa message endpoints
http.route({
  pathPrefix: "/api/store-skips/pending/",
  method: "GET",
  handler: getPendingSkipsHttp,
});

http.route({
  pathPrefix: "/api/store-skips/acknowledge/",
  method: "PATCH",
  handler: acknowledgeSkipHttp,
});

http.route({
  pathPrefix: "/api/pending-deletions/pending/",
  method: "GET",
  handler: getPendingDeletionsHttp,
});

http.route({
  pathPrefix: "/api/pending-deletions/acknowledge/",
  method: "PATCH",
  handler: acknowledgeDeletionHttp,
});

http.route({
  pathPrefix: "/api/pending-deletions/acknowledge-batch/",
  method: "PATCH",
  handler: acknowledgeDeletionsHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/store/pending/",
  method: "GET",
  handler: getPendingStoreMpesaMessagesHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/store/mark-processed/",
  method: "PATCH",
  handler: markStoreMessageAndroidProcessedHttp,
});

// Web retry endpoints
http.route({
  pathPrefix: "/api/mpesa-messages/web-retry/pending/",
  method: "GET",
  handler: getPendingWebRetriesHttp,
});

// Fix 2: one-time reconciliation — cloud-side pending list for Android to compare against local
http.route({
  pathPrefix: "/api/mpesa-messages/reconcile-pending/",
  method: "GET",
  handler: getPendingMpesaForReconcileHttp,
});

// Manual cleanup — delete old "pending" mpesa messages (dryRun-guarded, per-user)
http.route({
  pathPrefix: "/api/mpesa-messages/delete-old-pending/",
  method: "POST",
  handler: deleteOldPendingMessagesHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/web-retry/clear-flag/",
  method: "PATCH",
  handler: clearWebRetryFlagHttp,
});

//API Route to get subscription price
http.route({
  pathPrefix: "/api/subscription-price/",
  method: "GET",
  handler: getSubscriptionPrice,
});

//API Route to update subscription
http.route({
  pathPrefix: "/api/subscriptions/update/",
  method: "POST",
  handler: updateSubscription,
});

//API Route to get the active token bundle catalog
http.route({
  pathPrefix: "/api/token-bundles/",
  method: "GET",
  handler: getTokenBundles,
});

//API Route to deduct 1 token after a successful USSD dial not covered by a days-subscription
http.route({
  pathPrefix: "/api/token-bundles/consume/",
  method: "POST",
  handler: consumeToken,
});

// Route to get user subscription status
http.route({
  pathPrefix: "/api/users/",
  method: "GET", 
  handler: getUserSubscription,
});

// Route to get user subscription by phone number
http.route({
  pathPrefix: "/api/subscription/by-phone/",
  method: "GET",
  handler: getUserSubscriptionByPhone,
});

// Route to handle subscription options (CORS preflight)
http.route({
  pathPrefix: "/api/subscription/",
  method: "OPTIONS", 
  handler: handleSubscriptionOptions,
});

// Route to create a scheduled event
http.route({
  pathPrefix: "/api/scheduled-events/create/",
  method: "POST",
  handler: createScheduledEvent,
});

// Route to get scheduled events by user ID
http.route({
  pathPrefix: "/api/scheduled-events/",
  method: "GET",
  handler: getScheduledEvents,
});

// Route to get all pending scheduled events
http.route({
  pathPrefix: "/api/scheduled-events/pending/",
  method: "GET",
  handler: getPendingScheduledEvents,
});

// Route to get scheduled events by message ID
http.route({
  pathPrefix: "/api/scheduled-events/messageid/",
  method: "GET",
  handler: getScheduledEventsByMessageID,
});

http.route({
  pathPrefix: "/api/scheduled-events/update/",
  method: "PUT",
  handler: updateScheduledEvent,
});

// Route to update the status of a scheduled event
http.route({
  pathPrefix: "/api/scheduled-events/update-status/",
  method: "PATCH",
  handler: updateEventStatus,
});

// Route to check scheduled events
http.route({
  pathPrefix: "/api/scheduled-events/check/",
  method: "GET",
  handler: checkScheduledEvents,
});

// Route to delete a scheduled event
http.route({
  pathPrefix: "/api/scheduled-events/delete/",
  method: "DELETE",
  handler: deleteScheduledEvent,
});

// API Route to create or update user-sender relation
http.route({
  pathPrefix: "/api/user-sender-relations/create/",
  method: "POST",
  handler: createOrUpdateUserSenderRelation,
});

// API Route to get user-sender relations by userId
http.route({
  pathPrefix: "/api/user-sender-relations/user/",
  method: "GET",
  handler: getUserSenderRelationsByUserId,
});

// API Route to update lastUpdateTimeStamp
http.route({
  pathPrefix: "/api/user-sender-relations/update-timestamp/",
  method: "PATCH",
  handler: updateLastUpdateTimeStamp,
});

// API Route to delete user-sender relation
http.route({
  pathPrefix: "/api/user-sender-relations/delete/",
  method: "DELETE",
  handler: deleteUserSenderRelation,
});

// Bulk SMS wallet: start a top-up, read a top-up's status, read the wallet balance
http.route({
  path: "/api/sms-wallet/topup",
  method: "POST",
  handler: startSmsTopup,
});

http.route({
  path: "/api/sms-wallet/topup-status",
  method: "GET",
  handler: getSmsTopupStatus,
});

http.route({
  path: "/api/sms-wallet",
  method: "GET",
  handler: getSmsWallet,
});

// Bulk SMS sending: start a batch, read its progress, stop it
http.route({
  path: "/api/sms-batch/send",
  method: "POST",
  handler: sendSmsBatch,
});

http.route({
  path: "/api/sms-batch/status",
  method: "GET",
  handler: getSmsBatchStatus,
});

http.route({
  path: "/api/sms-batch/cancel",
  method: "POST",
  handler: cancelSmsBatch,
});

http.route({
  path: "/api/sms-batch/delete",
  method: "POST",
  handler: deleteSmsBatch,
});

// Bulk SMS own-keys providers: connect (test + save), list, choose, disconnect
http.route({
  path: "/api/sms-provider/connect",
  method: "POST",
  handler: connectSmsProvider,
});

http.route({
  path: "/api/sms-provider/list",
  method: "GET",
  handler: listSmsProviders,
});

http.route({
  path: "/api/sms-provider/use",
  method: "POST",
  handler: useSmsProvider,
});

http.route({
  path: "/api/sms-provider/disconnect",
  method: "POST",
  handler: disconnectSmsProvider,
});

http.route({
  path: "/api/sms-batch/list",
  method: "GET",
  handler: listSmsBatches,
});

http.route({
  path: "/api/sms-batch/detail",
  method: "GET",
  handler: getSmsBatchDetail,
});

http.route({
  path: "/stkpush/callback",
  method: "POST",
  handler: postStKPushCallback,
});

http.route({
  path: "/sms/callback",
  method: "POST",
  handler: postSMSCallback,
});


// Route to validate promo code
http.route({
  pathPrefix: "/api/promo-codes/validate/",
  method: "GET",
  handler: validatePromoCode,
});

// CORS preflight for promo codes
http.route({
  pathPrefix: "/api/promo-codes/",
  method: "OPTIONS",
  handler: handlePromoCodeOptions,
});

http.route({
  pathPrefix: "/api/promo-codes/create/",
  method: "POST",
  handler: createPromoCode,
});

http.route({
  pathPrefix: "/api/promo-codes/record-usage/",
  method: "POST",
  handler: recordPromoCodeUsage,
});

http.route({
  pathPrefix: "/api/promo-codes/all/",
  method: "GET",
  handler: getAllPromoCodes,
});

// Get specific promo code
http.route({
  pathPrefix: "/api/promo-codes/get/",
  method: "GET",
  handler: getPromoCodeByCode,
});

// Get promo code statistics
http.route({
  pathPrefix: "/api/promo-codes/stats/",
  method: "GET",
  handler: getPromoCodeStats,
});

// Route to apply promo code in standalone mode
http.route({
  pathPrefix: "/api/promo-codes/apply-standalone/",
  method: "POST",
  handler: applyPromoCodeStandalone,
});

// Route to create airtime transaction
http.route({
  pathPrefix: "/api/airtime-transactions/create/",
  method: "POST",
  handler: createAirtimeTransaction,
});

// Route to get user's airtime transactions
http.route({
  pathPrefix: "/api/airtime-transactions/user/",
  method: "GET",
  handler: getUserAirtimeTransactions,
});

// CORS preflight for airtime transactions
http.route({
  pathPrefix: "/api/airtime-transactions/",
  method: "OPTIONS",
  handler: handleAirtimeTransactionOptions,
});

//register device session
http.route({
  path: "/api/register-device-session/",
  method: "POST",
  handler: registerDeviceSession,
});

//validate device session
http.route({
  path: "/api/validate-device-session/",
  method: "POST",
  handler: validateDeviceSession,
});

//logout device session
http.route({
  path: "/api/logout-device/",
  method: "POST",
  handler: logoutDevice,
});

//clear session
http.route({
  path: "/api/clear-session/",
  method: "POST",
  handler: clearDeviceSession,
});

// ============= BRIDGE OFFERS ROUTES =============

http.route({
  pathPrefix: "/api/bridge/offers/create/",
  method: "POST",
  handler: createBridgeOffer,
});

http.route({
  pathPrefix: "/api/bridge/offers/",
  method: "GET",
  handler: getBridgeOffers,
});

http.route({
  pathPrefix: "/api/bridge/offers/update/",
  method: "PATCH",
  handler: updateBridgeOffer,
});

http.route({
  pathPrefix: "/api/bridge/offers/delete/",
  method: "DELETE",
  handler: deleteBridgeOffer,
});


// ============= BRIDGE DEVICES ROUTES =============

http.route({
  pathPrefix: "/api/bridge/devices/create/",
  method: "POST",
  handler: createBridgeDevice,
});

http.route({
  pathPrefix: "/api/bridge/devices/",
  method: "GET",
  handler: getBridgeDevices,
});

http.route({
  pathPrefix: "/api/bridge/devices/update/",
  method: "PATCH",
  handler: updateBridgeDevice,
});

http.route({
  pathPrefix: "/api/bridge/devices/update-offers/",
  method: "PATCH",
  handler: updateDeviceOffers,
});

http.route({
  pathPrefix: "/api/bridge/devices/delete/",
  method: "DELETE",
  handler: deleteBridgeDevice,
});

// ============= BRIDGE WHITELIST ROUTES =============

http.route({
  pathPrefix: "/api/bridge/whitelist/add/",
  method: "POST",
  handler: addToWhitelist,
});

http.route({
  pathPrefix: "/api/bridge/whitelist/",
  method: "GET",
  handler: getWhitelist,
});

http.route({
  pathPrefix: "/api/bridge/whitelist/check/",
  method: "GET",
  handler: isWhitelisted,
});

http.route({
  pathPrefix: "/api/bridge/whitelist/remove/",
  method: "DELETE",
  handler: removeFromWhitelist,
});

// ============= BRIDGE TRANSACTIONS ROUTES =============

http.route({
  pathPrefix: "/api/bridge/transactions/create/",
  method: "POST",
  handler: createBridgeTransaction,
});

http.route({
  pathPrefix: "/api/bridge/transactions/",
  method: "GET",
  handler: getBridgeTransactions,
});

http.route({
  pathPrefix: "/api/bridge/transactions/update-status/",
  method: "PATCH",
  handler: updateTransactionStatus,
});

http.route({
  pathPrefix: "/api/bridge/transactions/counts/",
  method: "GET",
  handler: getTransactionStatusCounts,
});

// ============= ONLINE BRIDGE OFFERS ROUTES =============

http.route({
  pathPrefix: "/api/online-bridge/offers/create/",
  method: "POST",
  handler: createOnlineBridgeOffer,
});

http.route({
  pathPrefix: "/api/online-bridge/offers/",
  method: "GET",
  handler: getOnlineBridgeOffers,
});

http.route({
  pathPrefix: "/api/online-bridge/offers/update/",
  method: "PATCH",
  handler: updateOnlineBridgeOffer,
});

http.route({
  pathPrefix: "/api/online-bridge/offers/delete/",
  method: "DELETE",
  handler: deleteOnlineBridgeOffer,
});

// ============= ONLINE BRIDGE DEVICES ROUTES =============

http.route({
  pathPrefix: "/api/online-bridge/devices/create/",
  method: "POST",
  handler: createOnlineBridgeDevice,
});

http.route({
  pathPrefix: "/api/online-bridge/devices/",
  method: "GET",
  handler: getOnlineBridgeDevices,
});

http.route({
  pathPrefix: "/api/online-bridge/devices/update/",
  method: "PATCH",
  handler: updateOnlineBridgeDevice,
});

http.route({
  pathPrefix: "/api/online-bridge/devices/update-offers/",
  method: "PATCH",
  handler: updateOnlineDeviceOffers,
});

http.route({
  pathPrefix: "/api/online-bridge/devices/delete/",
  method: "DELETE",
  handler: deleteOnlineBridgeDevice,
});

// ============= ONLINE BRIDGE TIME CONFIG ROUTES =============

http.route({
  pathPrefix: "/api/online-bridge/time-configs/create/",
  method: "POST",
  handler: createOnlineBridgeTimeConfig,
});

http.route({
  pathPrefix: "/api/online-bridge/time-configs/",
  method: "GET",
  handler: getOnlineBridgeTimeConfigs,
});

http.route({
  pathPrefix: "/api/online-bridge/time-configs/update/",
  method: "PATCH",
  handler: updateOnlineBridgeTimeConfig,
});

http.route({
  pathPrefix: "/api/online-bridge/time-configs/delete/",
  method: "DELETE",
  handler: deleteOnlineBridgeTimeConfig,
});

// ============= ONLINE BRIDGE WHITELIST ROUTES =============

http.route({
  pathPrefix: "/api/online-bridge/whitelist/add/",
  method: "POST",
  handler: addToOnlineWhitelist,
});

http.route({
  pathPrefix: "/api/online-bridge/whitelist/",
  method: "GET",
  handler: getOnlineWhitelist,
});

http.route({
  pathPrefix: "/api/online-bridge/whitelist/is-whitelisted/",
  method: "GET",
  handler: isOnlineWhitelisted,
});

http.route({
  pathPrefix: "/api/online-bridge/whitelist/remove/",
  method: "DELETE",
  handler: removeFromOnlineWhitelist,
});

http.route({
  pathPrefix: "/api/bridge/transactions/delete/",
  method: "DELETE",
  handler: deleteBridgeTransaction,
});

http.route({
  pathPrefix: "/api/bridge/transactions/delete-all/",
  method: "DELETE",
  handler: deleteAllTransactionsForDevice,
});

// ============================================
// TOTAL COMMISSION ROUTES
// ============================================

// Get total commission by userId and day
http.route({
  pathPrefix: "/api/total-commission/",
  method: "GET",
  handler: getTotalCommission,
});

// Get all commissions for a user
http.route({
  pathPrefix: "/api/total-commission/user/",
  method: "GET",
  handler: getTotalCommissionByUser,
});

// Get commissions for a user within a date range
http.route({
  pathPrefix: "/api/total-commission/user/range/",
  method: "GET",
  handler: getTotalCommissionByUserRange,
});

// Get all commissions for a specific day
http.route({
  pathPrefix: "/api/total-commission/day/",
  method: "GET",
  handler: getTotalCommissionByDay,
});

// Create or update total commission
http.route({
  pathPrefix: "/api/total-commission/upsert/",
  method: "POST",
  handler: upsertTotalCommission,
});

// Increment total commission
http.route({
  pathPrefix: "/api/total-commission/increment/",
  method: "POST",
  handler: incrementTotalCommission,
});

// Delete total commission
http.route({
  pathPrefix: "/api/total-commission/delete/",
  method: "DELETE",
  handler: deleteTotalCommission,
});

/**
 * POST /api/online-bridge/transactions/create/
 * Create a new Online Bridge transaction
 */
http.route({
  path: "/api/online-bridge/transactions/create/",
  method: "POST",
  handler: createOnlineBridgeTransaction,
});

/**
 * GET /api/online-bridge/transactions/
 * Get all Online Bridge transactions for a user
 */
http.route({
  path: "/api/online-bridge/transactions/",
  method: "GET",
  handler: getOnlineBridgeTransactions,
});

/**
 * GET /api/online-bridge/transactions/by-device/?deviceId=X
 * Get Online Bridge transactions for one device (bounded fetch by device index)
 */
http.route({
  path: "/api/online-bridge/transactions/by-device/",
  method: "GET",
  handler: getOnlineBridgeTransactionsByDevice,
});

/**
 * POST /api/online-bridge/transactions/by-ids/
 * Get the current state of specific transactions (bounded fetch by ids)
 */
http.route({
  path: "/api/online-bridge/transactions/by-ids/",
  method: "POST",
  handler: getOnlineBridgeTransactionsByIds,
});

/**
 * POST /api/online-bridge/transactions/by-sms/
 * Heal orphaned sender rows: fetch server copies matching given M-Pesa messages (bounded)
 */
http.route({
  path: "/api/online-bridge/transactions/by-sms/",
  method: "POST",
  handler: getOnlineBridgeTransactionsBySmsContents,
});

/**
 * GET /api/online-bridge/transactions/pending/
 * Get pending Online Bridge transactions for a receiver
 */
http.route({
  path: "/api/online-bridge/transactions/pending/",
  method: "GET",
  handler: getPendingOnlineBridgeTransactions,
});

/**
 * PATCH /api/online-bridge/transactions/update-status/
 * Update Online Bridge transaction status
 */
http.route({
  path: "/api/online-bridge/transactions/update-status/",
  method: "PATCH",
  handler: updateOnlineBridgeTransactionStatus,
});

/**
 * DELETE /api/online-bridge/transactions/delete/
 * Delete Online Bridge transaction
 */
http.route({
  path: "/api/online-bridge/transactions/delete/",
  method: "DELETE",
  handler: deleteOnlineBridgeTransaction,
});

/**
 * GET /api/online-bridge/transactions/stats/
 * Get Online Bridge transaction status counts
 */
http.route({
  path: "/api/online-bridge/transactions/stats/",
  method: "GET",
  handler: getOnlineBridgeTransactionStats,
});

/**
 * GET /api/online-bridge/transactions/cleanup-executing/?userId=...
 * One-time: soft-delete transactions stuck in "Executing" for > 5 min (or &olderThanMs=).
 */
http.route({
  path: "/api/online-bridge/transactions/cleanup-executing/",
  method: "GET",
  handler: cleanupStaleExecutingTransactions,
});

http.route({
  path: "/api/online-bridge/transactions/batch-create/",
  method: "POST",
  handler: batchCreateOnlineBridgeTransactions,
});


http.route({
  pathPrefix: "/api/service-status/update/",
  method: "POST",
  handler: updateServiceStatus,
});

http.route({
  pathPrefix: "/api/service-status/",
  method: "GET",
  handler: getServiceStatus,
});

http.route({
  pathPrefix: "/api/service-status/batch/",
  method: "POST",
  handler: getMultipleServiceStatuses,
});

http.route({
  pathPrefix: "/api/device-heartbeat/",
  method: "POST",
  handler: updateDeviceHeartbeat,
});

http.route({
  pathPrefix: "/api/device-heartbeat-and-validate/",
  method: "POST",
  handler: updateHeartbeatAndValidateSession,
});

http.route({
  pathPrefix: "/api/device-online-status/batch/",
  method: "POST",
  handler: getBatchDeviceOnlineStatus,
});

http.route({
  pathPrefix: "/api/device-heartbeat/test/",
  method: "POST",
  handler: setDeviceHeartbeatTestHandler,
});


http.route({
  pathPrefix: "/api/online-service-status/update/",
  method: "POST",
  handler: updateOnlineServiceStatus,
});

http.route({
  pathPrefix: "/api/online-service-status/get/",
  method: "GET",
  handler: getOnlineServiceStatus,
});

http.route({
  pathPrefix: "/api/online-service-status/batch/",
  method: "POST",
  handler: getOnlineBatchServiceStatus,
});

http.route({
  path: "/api/online-bridge/transactions/batch-update-status/",
  method: "PATCH",
  handler: batchUpdateOnlineBridgeTransactionStatuses,
});

http.route({
  pathPrefix: "/api/get-phone/",
  method: "GET",
  handler: getPhoneByUserId,
});


http.route({
  pathPrefix: "/api/clear-subscription/",
  method: "POST",
  handler: clearUserSubscriptionHttp,
});

http.route({
  pathPrefix: "/api/delete-user/",
  method: "DELETE",
  handler: deleteUserByPhoneHttp,
});

// ============= USSD HISTORY ROUTES =============

http.route({
  pathPrefix: "/api/ussd-history/create/",
  method: "POST",
  handler: createUSSDHistory,
});

http.route({
  pathPrefix: "/api/ussd-history/",
  method: "GET",
  handler: getUSSDHistory,
});

http.route({
  pathPrefix: "/api/ussd-history/statuses/",
  method: "GET",
  handler: getAvailableStatuses,
});

http.route({
  pathPrefix: "/api/ussd-history/delete/",
  method: "DELETE",
  handler: deleteUSSDHistory,
});

http.route({
  pathPrefix: "/api/ussd-history/clear/",
  method: "DELETE",
  handler: clearUSSDHistory,
});

http.route({
  pathPrefix: "/api/ussd-history/pending-web-dials/",
  method: "GET",
  handler: getPendingWebDials,
});

http.route({
  pathPrefix: "/api/ussd-history/mark-executing/",
  method: "PATCH",
  handler: markWebDialExecuting,
});

http.route({
  pathPrefix: "/api/ussd-history/update-status/",
  method: "PATCH",
  handler: updateWebDialStatus,
});

// GET all retry configs for a user
http.route({
  pathPrefix: "/api/retry-configs/",
  method: "GET",
  handler: getAllRetryConfigs,
});

// POST create retry config
http.route({
  pathPrefix: "/api/retry-configs/create/",
  method: "POST",
  handler: createRetryConfig,
});

// PATCH update retry config
http.route({
  pathPrefix: "/api/retry-configs/update/",
  method: "PATCH",
  handler: updateRetryConfig,
});

// DELETE retry config
http.route({
  pathPrefix: "/api/retry-configs/delete/",
  method: "DELETE",
  handler: deleteRetryConfig,
});

http.route({
  path: "/api/ussd-codes/",
  method: "GET",
  handler: getUssdCodesHttp,
});

http.route({
  path: "/api/ussd-codes/update/",
  method: "POST",
  handler: updateUssdCodesHttp,
});

http.route({
  path: "/api/mode-settings/",
  method: "GET",
  handler: getModeSettings,
});

http.route({
  path: "/api/mode-settings/update/",
  method: "POST",
  handler: updateModeSettings,
});

http.route({
  path: "/api/logs",
  method: "POST",
  handler: insertLogsHttp,
});
 
http.route({
  path: "/api/logs",
  method: "GET",
  handler: getLogsHttp,
});

http.route({
  path: "/api/logs",
  method: "DELETE",
  handler: deleteLogsHandler,
});

http.route({
  path: "/api/logs/health",
  method: "GET",
  handler: logsHealthCheckHttp,
});

http.route({
  path: "/api/admin/clear-all-data",
  method: "POST",
  handler: clearAllDataHandler,
});

// Switched off 2026-12-31: open to anyone, no sign-in check.
// http.route({
//   path: "/api/admin/set-admin-by-email",
//   method: "POST",
//   handler: setAdminByEmailHttp,
// });

http.route({
  pathPrefix: "/api/users/update-profile/",
  method: "PATCH",
  handler: updateUserProfile,
});

http.route({
  pathPrefix: "/api/users/check-phone-availability/",
  method: "GET",
  handler: checkPhoneAvailabilityHttp,
});

http.route({
  pathPrefix: "/api/users/change-phone/",
  method: "POST",
  handler: changePhoneNumberHttp,
});

http.route({
  pathPrefix: "/api/otp/send-phone/",
  method: "POST",
  handler: sendPhoneOtpHttp,
});

http.route({
  pathPrefix: "/api/users/get-by-email/",
  method: "GET",
  handler: getUserByEmailHttp,
});

http.route({
  path: "/api/email-token/send/",
  method: "POST",
  handler: sendEmailTokenHttp,
});

http.route({
  path: "/api/email-token/verify/",
  method: "POST",
  handler: verifyEmailTokenHttp,
});

http.route({
  path: "/api/users/ensure-clerk/",
  method: "POST",
  handler: ensureClerkUser,
});

// ============= STATS SYNC ROUTES =============

http.route({
  path: "/api/stats/commission-by-type/upsert/",
  method: "POST",
  handler: upsertCommissionByTypeHttp,
});

http.route({
  path: "/api/stats/autosaver/upsert/",
  method: "POST",
  handler: upsertAutoSaverStatsHttp,
});

http.route({
  path: "/api/web-session/register/",
  method: "POST",
  handler: registerWebSessionHttp,
});

http.route({
  path: "/api/fcm-token/register/",
  method: "POST",
  handler: registerFcmTokenHttp,
});

http.route({
  path: "/api/fcm-token/get/",
  method: "GET",
  handler: getFcmTokenHttp,
});

http.route({
  path: "/api/balance/result/",
  method: "POST",
  handler: submitBalanceResultHttp,
});

http.route({
  pathPrefix: "/api/blacklist/",
  method: "GET",
  handler: getBlacklistHttp,
});

http.route({
  pathPrefix: "/api/blacklist/create/",
  method: "POST",
  handler: addToBlacklistHttp,
});

http.route({
  pathPrefix: "/api/blacklist/delete/",
  method: "DELETE",
  handler: removeFromBlacklistHttp,
});

// ── AutoTopup routes ──────────────────────────────────────────────────────────

http.route({
  pathPrefix: "/api/autotopup/settings/",
  method: "POST",
  handler: upsertAutoTopupSettingsHttp,
});

http.route({
  pathPrefix: "/api/autotopup/watch/create/",
  method: "POST",
  handler: upsertAutoTopupWatchHttp,
});

http.route({
  pathPrefix: "/api/autotopup/watch/delete/",
  method: "POST",
  handler: deleteAutoTopupWatchHttp,
});

http.route({
  pathPrefix: "/api/autotopup/history/create/",
  method: "POST",
  handler: insertAutoTopupHistoryHttp,
});

// ── Bridge AutoTopup routes ────────────────────────────────────────────────────

http.route({
  pathPrefix: "/api/bridge-autotopup/settings/",
  method: "POST",
  handler: upsertBridgeAutoTopupSettingsHttp,
});

http.route({
  pathPrefix: "/api/bridge-autotopup/watch/create/",
  method: "POST",
  handler: upsertBridgeAutoTopupWatchHttp,
});

http.route({
  pathPrefix: "/api/bridge-autotopup/watch/delete/",
  method: "POST",
  handler: deleteBridgeAutoTopupWatchHttp,
});

http.route({
  pathPrefix: "/api/bridge-autotopup/history/create/",
  method: "POST",
  handler: insertBridgeAutoTopupHistoryHttp,
});

http.route({
  pathPrefix: "/api/phone-profiles/get-or-create/",
  method: "POST",
  handler: getOrCreatePhoneProfileHttp,
});

http.route({
  pathPrefix: "/api/phone-profiles/get-by-phone/",
  method: "GET",
  handler: getPhoneProfileByPhone,
});

http.route({
  pathPrefix: "/api/pattern-offers/",
  method: "GET",
  handler: getServerPatternOffersHttp,
});

http.route({
  pathPrefix: "/api/safapp-offers/",
  method: "GET",
  handler: getServerSafAppOffersHttp,
});

http.route({
  pathPrefix: "/api/safapp-switch/",
  method: "POST",
  handler: setSafAppSwitchHttp,
});

http.route({
  path: "/api/bundles/retry-settings/",
  method: "POST",
  handler: setBundleRetrySettingsHttp,
});

http.route({
  pathPrefix: "/api/transactions/counts/",
  method: "GET",
  handler: getTransactionCountsHttp,
});

// GET distinct userIds with a transaction today (Africa/Nairobi day boundary)
http.route({
  path: "/api/mpesa-messages/distinct-users-today/",
  method: "GET",
  handler: getDistinctUserCountTodayHttp,
});

http.route({
  path: "/api/app-config/",
  method: "GET",
  handler: getAppConfigHttp,
});

http.route({
  path: "/api/check-access/",
  method: "GET",
  handler: checkAccessHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/auto-scheduled/",
  method: "GET",
  handler: getAutoScheduledMessagesHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/by-transaction-id/",
  method: "GET",
  handler: getMpesaMessageByTransactionIdHttp,
});

http.route({
  pathPrefix: "/api/mpesa-messages/today-pending/",
  method: "GET",
  handler: getTodayPendingMessagesHttp,
});

http.route({
  pathPrefix: "/api/stats/migrate-user/",
  method: "POST",
  handler: migrateUserMessageStatsHttp,
});

http.route({
  pathPrefix: "/api/online-bridge/migrate-daily-counts/",
  method: "POST",
  handler: migrateOnlineBridgeDailyCountsHttp,
});

export default http;
