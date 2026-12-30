// Readable copies of the days-subscription dates on the users table (East Africa time, UTC+3).
// subscriptionEnds (unix seconds) stays the real value the app and expiry job use; these two
// text fields are for people reading the table. Every place that writes a days subscription
// must spread subscriptionDateFields(...) / subscriptionUpdatedFields() into its patch.

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

export function formatEAT(ms: number): string {
  const iso = new Date(ms + EAT_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

export function subscriptionUpdatedFields() {
  return { subscriptionUpdatedAt: formatEAT(Date.now()) };
}

export function subscriptionDateFields(endsSeconds: number | undefined) {
  return {
    subscriptionEndDate:
      endsSeconds === undefined ? undefined : formatEAT(endsSeconds * 1000),
    ...subscriptionUpdatedFields(),
  };
}
