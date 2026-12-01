// Bulk SMS helpers for the website. Same rules as the phone app (number cleaning, VCF reading, SMS
// part sizes). The PRICE is not here on purpose: the server decides it and the page reads it.

export const PLAIN_PART_LIMIT = 160;
export const SPECIAL_PART_LIMIT = 70;
export const MAX_PARTS = 10;
export const MAX_RECIPIENTS_PER_BATCH = 5000;

export type NumberCheck = { ok: true; number: string } | { ok: false; reason: string };

// Accepts 07XX / 01XX, +254 / 254 and bare 9-digit forms; returns 254XXXXXXXXX.
export function checkKenyanNumber(raw: string): NumberCheck {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 9) return { ok: false, reason: "Too short to be a mobile number" };
  if (digits.length > 12) return { ok: false, reason: "Too long to be a mobile number" };
  if (digits.startsWith("254") && digits.length === 12 && "71".includes(digits[3])) return { ok: true, number: digits };
  if (digits.startsWith("0") && digits.length === 10 && "71".includes(digits[1])) {
    return { ok: true, number: "254" + digits.slice(1) };
  }
  if (digits.length === 9 && "71".includes(digits[0])) return { ok: true, number: "254" + digits };
  if ((digits.startsWith("254") && digits.length === 12) || (digits.startsWith("0") && digits.length === 10)) {
    return { ok: false, reason: "Landline or not a mobile number" };
  }
  return { ok: false, reason: "Not a valid Kenyan mobile number" };
}

export interface Recipient {
  name: string;
  number: string; // 2547XXXXXXXX
  raw: string;
}
export interface RemovedNumber {
  name: string;
  raw: string;
  reason: string;
}
export interface VcfReport {
  fileName: string;
  contacts: number;
  found: number;
  ready: Recipient[];
  removed: RemovedNumber[];
}

// Reads a .vcf file's text: every phone number found, cleaned, invalid ones and repeats removed.
export function parseVcf(fileName: string, content: string): VcfReport {
  // Unfold long lines (a line starting with a space or tab continues the previous one)
  const lines: string[] = [];
  for (const line of content.split(/\r\n|\n|\r/)) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }

  const cards: { name: string; numbers: string[] }[] = [];
  let current: { name: string; numbers: string[] } | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const upper = line.toUpperCase();
    if (upper === "BEGIN:VCARD") {
      current = { name: "", numbers: [] };
      continue;
    }
    if (upper === "END:VCARD") {
      if (current) cards.push(current);
      current = null;
      continue;
    }
    if (!current || !line.includes(":")) continue;
    // e.g. "item1.TEL;TYPE=CELL:+254 712 345 678" -> key "TEL"
    const head = line.slice(0, line.indexOf(":"));
    const key = head.split(";")[0].split(".").pop()!.toUpperCase();
    const value = line.slice(line.indexOf(":") + 1).trim();
    if (key === "FN" && value) current.name = value;
    else if (key === "N" && !current.name) {
      current.name = value.split(";").filter((p) => p.trim()).reverse().join(" ").trim();
    } else if (key === "TEL" && value) current.numbers.push(value);
  }

  const ready: Recipient[] = [];
  const removed: RemovedNumber[] = [];
  const seen = new Set<string>();
  let found = 0;
  for (const card of cards) {
    const name = card.name || "No name";
    for (const raw of card.numbers) {
      found++;
      const check = checkKenyanNumber(raw);
      if (check.ok) {
        if (seen.has(check.number)) removed.push({ name, raw, reason: "Same number already in the list" });
        else {
          seen.add(check.number);
          ready.push({ name, number: check.number, raw });
        }
      } else {
        removed.push({ name, raw, reason: check.reason });
      }
    }
  }
  return { fileName, contacts: cards.length, found, ready, removed };
}

export const hasSpecialChars = (message: string) => [...message].some((c) => c.charCodeAt(0) > 0x7f);

export function partsFor(message: string): number {
  if (message.length === 0) return 1;
  const limit = hasSpecialChars(message) ? SPECIAL_PART_LIMIT : PLAIN_PART_LIMIT;
  return Math.max(1, Math.ceil(message.length / limit));
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export const costFor = (recipients: number, parts: number, pricePerPart: number) =>
  round2(recipients * parts * pricePerPart);

export const ksh = (n: number) =>
  "KSh " + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const count = (n: number) => n.toLocaleString("en-US");

export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
