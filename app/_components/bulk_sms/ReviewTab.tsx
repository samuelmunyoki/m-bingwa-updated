"use client";

import { Button } from "@/components/ui/button";
import { costFor, count, ksh } from "@/lib/bulkSms";

// Plain summary before anything is sent. The cost is worked out with the price the SERVER reports.
export default function ReviewTab({
  useOwnKeys,
  providerLabel,
  recipientCount,
  sourceLabel,
  message,
  parts,
  pricePerPart,
  balance,
  sending,
  sendError,
  onSend,
  onBack,
  onTopUp,
}: {
  useOwnKeys: boolean;
  providerLabel: string | null; // the provider in use when sending with own keys
  recipientCount: number;
  sourceLabel: string;
  message: string;
  parts: number;
  pricePerPart: number | undefined;
  balance: number | undefined;
  sending: boolean;
  sendError: string | null;
  onSend: () => void;
  onBack: () => void;
  onTopUp: (suggested: number) => void;
}) {
  const cost = pricePerPart === undefined ? null : costFor(recipientCount, parts, pricePerPart);
  const lowBalance = !useOwnKeys && cost !== null && balance !== undefined && cost > balance;
  const shortfall = lowBalance && cost !== null && balance !== undefined ? cost - balance : 0;
  const routeOk = !useOwnKeys || !!providerLabel;
  const priceMissing = !useOwnKeys && cost === null;
  const canSend = recipientCount > 0 && message.trim().length > 0 && routeOk && !priceMissing && !lowBalance && !sending;

  const Row = ({ k, v }: { k: string; v: string }) => (
    <div className="flex justify-between py-0.5 text-sm">
      <span className="text-neutral-500">{k}</span>
      <span className="font-medium text-neutral-800 dark:text-neutral-100">{v}</span>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3">
        <Row k="Route" v={useOwnKeys ? `${providerLabel ?? "not set"} (your API)` : "M-Bingwa built-in"} />
        <Row k="Recipients from" v={sourceLabel} />
        <Row k="Recipients" v={count(recipientCount)} />
        <Row k="SMS parts each" v={String(parts)} />
        <Row k="Total SMS" v={count(recipientCount * parts)} />
        <div className="border-t border-neutral-200 dark:border-neutral-700 my-2" />
        <div className="flex items-end justify-between">
          <span className="font-semibold">Cost</span>
          <span className="text-xl font-bold text-emerald-600">
            {useOwnKeys ? `Billed by ${providerLabel ?? "provider"}` : cost === null ? "Unavailable" : ksh(cost)}
          </span>
        </div>
        <p className="text-xs text-neutral-500 mt-1">
          {useOwnKeys
            ? "Charged to your own provider account at your rates. M-Bingwa charges nothing."
            : cost === null
              ? "The price could not be loaded yet. Check your internet and open this tab again."
              : `${count(recipientCount)} × ${parts} part(s) × ${ksh(pricePerPart!)}, deducted from wallet`}
        </p>
      </div>

      <div>
        <h3 className="font-semibold text-neutral-700 dark:text-neutral-200 mb-1">Message that will be sent</h3>
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 text-sm whitespace-pre-line">
          {message.trim() ? message : "No message written yet. Go back to Compose to write one."}
        </div>
      </div>

      {lowBalance && (
        <div className="rounded-lg border border-red-500 p-3 text-sm text-red-600 space-y-2">
          <p>Wallet too low for this send. You need {ksh(shortfall)} more.</p>
          <Button size="sm" onClick={() => onTopUp(Math.max(10, Math.ceil(shortfall)))}>
            Top up with M-Pesa
          </Button>
        </div>
      )}
      {sendError && <p className="text-sm font-semibold text-red-600 text-center">{sendError}</p>}

      <div className="flex gap-2">
        <Button variant="outline" onClick={onBack} disabled={sending}>
          Back to Compose
        </Button>
        <Button className="flex-1" disabled={!canSend} onClick={onSend}>
          {sending ? "Sending…" : `Send to ${count(recipientCount)} recipient${recipientCount === 1 ? "" : "s"}`}
        </Button>
      </div>
    </div>
  );
}
