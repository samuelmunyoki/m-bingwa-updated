// The ONE place the Bulk SMS price lives. The server charges and refunds with it, and the app and
// the website read it from the wallet call, so changing this line and deploying Convex changes it
// everywhere. KSh per SMS part.
export const PRICE_PER_PART = 0.3;
