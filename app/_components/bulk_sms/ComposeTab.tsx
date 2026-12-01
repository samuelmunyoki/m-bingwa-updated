"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_PARTS,
  MAX_RECIPIENTS_PER_BATCH,
  PLAIN_PART_LIMIT,
  SPECIAL_PART_LIMIT,
  VcfReport,
  checkKenyanNumber,
  count,
  hasSpecialChars,
  parseVcf,
  partsFor,
} from "@/lib/bulkSms";

// Recipients (typed numbers and/or an uploaded VCF file) and the message.
export default function ComposeTab({
  typed,
  setTyped,
  vcf,
  setVcf,
  message,
  setMessage,
  recipientCount,
  onReview,
}: {
  typed: string[];
  setTyped: (v: string[]) => void;
  vcf: VcfReport | null;
  setVcf: (v: VcfReport | null) => void;
  message: string;
  setMessage: (v: string) => void;
  recipientCount: number;
  onReview: () => void;
}) {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const inVcf = (n: string) => !!vcf?.ready.some((r) => r.number === n);

  const addTyped = () => {
    const check = checkKenyanNumber(input);
    if (!check.ok) {
      setInputError(check.reason);
      return;
    }
    if (typed.includes(check.number) || inVcf(check.number)) {
      setInputError("This number is already added.");
      return;
    }
    setTyped([...typed, check.number]);
    setInput("");
    setInputError(null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    try {
      const text = await file.text();
      const report = parseVcf(file.name, text);
      if (report.found === 0) {
        setFileError("No contacts with phone numbers were found in this file. Pick a .vcf file exported from your contacts.");
        return;
      }
      setVcf(report);
      setShowRemoved(false);
    } catch {
      setFileError("Could not read this file. Try another one.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const parts = partsFor(message);
  const tooLong = parts > MAX_PARTS;
  const tooMany = recipientCount > MAX_RECIPIENTS_PER_BATCH;

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 space-y-2">
        <h3 className="font-semibold text-neutral-700 dark:text-neutral-200">Type a number</h3>
        <div className="flex gap-2">
          <Input
            type="tel"
            placeholder="e.g. 0712 345 678"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setInputError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && addTyped()}
          />
          <Button onClick={addTyped}>Add</Button>
        </div>
        {inputError && <p className="text-sm text-red-600">{inputError}</p>}
        {typed.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {typed.map((n) => (
              <span
                key={n}
                className="inline-flex items-center gap-1 rounded-full bg-neutral-100 dark:bg-neutral-800 px-3 py-1 text-sm"
              >
                {n}
                <button aria-label={`Remove ${n}`} onClick={() => setTyped(typed.filter((t) => t !== n))}>
                  <X className="w-3.5 h-3.5 text-neutral-500" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 space-y-2">
        <h3 className="font-semibold text-neutral-700 dark:text-neutral-200">Upload a contacts file (VCF)</h3>
        <input
          ref={fileRef}
          type="file"
          accept=".vcf,.vcard,text/vcard,text/x-vcard"
          className="hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          {vcf ? "Choose another file" : "Choose VCF file"}
        </Button>
        {fileError && <p className="text-sm text-red-600">{fileError}</p>}
        {vcf && (
          <div className="text-sm space-y-1">
            <div className="text-neutral-700 dark:text-neutral-200">
              <b>{vcf.fileName}</b>: {count(vcf.contacts)} contacts, {count(vcf.found)} numbers found.{" "}
              <span className="text-emerald-600 font-medium">{count(vcf.ready.length)} ready</span>
              {vcf.removed.length > 0 && (
                <>
                  ,{" "}
                  <button className="text-amber-600 underline" onClick={() => setShowRemoved(!showRemoved)}>
                    {count(vcf.removed.length)} removed
                  </button>
                </>
              )}
              .{" "}
              <button className="text-red-600 underline" onClick={() => setVcf(null)}>
                Clear file
              </button>
            </div>
            {showRemoved && (
              <ul className="max-h-40 overflow-y-auto text-xs text-neutral-600 dark:text-neutral-300 space-y-0.5">
                {vcf.removed.map((r, i) => (
                  <li key={i}>
                    {r.name} · {r.raw} — {r.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 space-y-2">
        <h3 className="font-semibold text-neutral-700 dark:text-neutral-200">Message</h3>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          placeholder="Write your message here"
          className="w-full rounded-md border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 p-2 text-sm"
        />
        <p className="text-xs text-neutral-500">
          {count(message.length)} characters · {parts} SMS part{parts === 1 ? "" : "s"} each
          {hasSpecialChars(message) && ` · special characters: ${SPECIAL_PART_LIMIT} per part`}
          {!hasSpecialChars(message) && ` · ${PLAIN_PART_LIMIT} per part`}
        </p>
        {tooLong && (
          <p className="text-sm text-red-600 font-medium">
            This message is too long. The most is {MAX_PARTS} SMS parts (about {MAX_PARTS * PLAIN_PART_LIMIT} characters, or{" "}
            {MAX_PARTS * SPECIAL_PART_LIMIT} with emoji or special characters).
          </p>
        )}
      </section>

      <div className="flex items-center justify-between">
        <span className="text-sm text-neutral-600 dark:text-neutral-300">
          <b>{count(recipientCount)}</b> recipient{recipientCount === 1 ? "" : "s"} selected
        </span>
        <Button disabled={recipientCount === 0 || !message.trim() || tooLong || tooMany} onClick={onReview}>
          Review before sending
        </Button>
      </div>
      {tooMany && (
        <p className="text-sm text-red-600 font-medium">
          A batch can have at most {count(MAX_RECIPIENTS_PER_BATCH)} numbers. Send the rest in another batch.
        </p>
      )}
    </div>
  );
}
