"use client";

import { useEffect, useState } from "react";
import { useAction, useQuery, useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ksh } from "@/lib/bulkSms";

const QUICK_AMOUNTS = [50, 100, 200, 500, 1000];
const MIN_TOPUP = 10;
const STILL_WAITING_MS = 3 * 60 * 1000;

// 2547XXXXXXXX -> 07XXXXXXXX, how people type their number
const toLocal = (n: string | null | undefined) => {
  if (!n) return "";
  const d = n.replace(/\D/g, "");
  return d.startsWith("254") ? "0" + d.slice(3) : d;
};

// Top up the Bulk SMS wallet with M-Pesa. The server sends the PIN prompt to the number given and
// only credits the wallet when M-Pesa confirms; this dialog just follows the live status.
export default function TopUpDialog({
  open,
  onClose,
  userId,
  suggested,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  suggested?: number;
}) {
  const { isAuthenticated } = useConvexAuth();
  const startTopup = useAction(api.features.smsWebActions.startTopup);
  const info = useQuery(api.features.smsWeb.getTopupInfo, open && isAuthenticated ? { profileId: userId } : "skip");

  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [topupId, setTopupId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stillWaiting, setStillWaiting] = useState(false);

  const status = useQuery(
    api.features.smsWeb.getTopupStatus,
    topupId && isAuthenticated ? { profileId: userId, topupId } : "skip"
  );

  // Fresh form each time the dialog opens
  useEffect(() => {
    if (open) {
      setTopupId(null);
      setError(null);
      setBusy(false);
      setStillWaiting(false);
      setAmount(suggested && suggested >= MIN_TOPUP ? String(Math.ceil(suggested)) : "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Pre-fill the number saved on this phone profile (only if the box is still empty)
  useEffect(() => {
    if (open && info?.phoneNumber && !phone) setPhone(toLocal(info.phoneNumber));
  }, [open, info?.phoneNumber, phone]);

  const phase: "form" | "waiting" | "done" | "failed" = !topupId
    ? "form"
    : status?.status === "PAID"
      ? "done"
      : status?.status === "CANCELLED" || status?.status === "FAILED"
        ? "failed"
        : "waiting";

  // After 3 minutes of waiting, tell the user it may still arrive
  useEffect(() => {
    if (phase !== "waiting") return;
    const t = setTimeout(() => setStillWaiting(true), STILL_WAITING_MS);
    return () => clearTimeout(t);
  }, [phase]);

  const amountNumber = Number(amount);
  const amountOk = Number.isInteger(amountNumber) && amountNumber >= MIN_TOPUP;

  const start = async () => {
    setError(null);
    if (!amountOk) {
      setError(`Enter a whole amount of at least KSh ${MIN_TOPUP}.`);
      return;
    }
    setBusy(true);
    try {
      const res = await startTopup({ profileId: userId, phoneNumber: phone, amount: amountNumber });
      if (!res.success || !res.topupId) {
        setError(res.error ?? "Could not start the top-up. Try again.");
        return;
      }
      setTopupId(res.topupId);
    } catch (e: any) {
      setError(e?.message ?? "Could not start the top-up. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o: boolean) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Top up wallet</DialogTitle>
          <DialogDescription>
            Pay with M-Pesa. The money is added to your Bulk SMS wallet as soon as the payment is received.
          </DialogDescription>
        </DialogHeader>

        {phase === "form" && (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-neutral-500">M-Pesa number</label>
              <Input
                type="tel"
                placeholder="e.g. 0712 345 678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <p className="text-xs text-neutral-500 mt-1">
                You will get an M-Pesa prompt on this number. Enter your M-Pesa PIN to confirm.
              </p>
            </div>
            <div>
              <label className="text-xs text-neutral-500">Amount (KSh)</label>
              <div className="flex flex-wrap gap-2 mb-2">
                {QUICK_AMOUNTS.map((a) => (
                  <button
                    key={a}
                    onClick={() => setAmount(String(a))}
                    className={`rounded-full border px-3 py-1 text-sm ${
                      amount === String(a)
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "border-neutral-300 dark:border-neutral-600"
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <Input
                type="number"
                min={MIN_TOPUP}
                placeholder={`At least ${MIN_TOPUP}`}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
            <Button className="w-full" disabled={busy || !phone.trim() || !amountOk} onClick={start}>
              {busy ? "Sending prompt…" : amountOk ? `Pay ${ksh(amountNumber)} with M-Pesa` : "Pay with M-Pesa"}
            </Button>
          </div>
        )}

        {phase === "waiting" && (
          <div className="space-y-2 text-center py-2">
            <p className="font-medium">Enter your M-Pesa PIN on your phone to complete the payment.</p>
            <p className="text-sm text-neutral-500">Waiting for confirmation…</p>
            {stillWaiting && (
              <p className="text-sm text-amber-600">
                Still waiting. If you already paid, the money will be added automatically within a few minutes.
              </p>
            )}
            <Button variant="outline" onClick={onClose}>
              Close (the top-up continues)
            </Button>
          </div>
        )}

        {phase === "done" && (
          <div className="space-y-2 text-center py-2">
            <p className="text-lg font-semibold text-emerald-600">
              {ksh(status?.amount ?? 0)} added to your wallet
            </p>
            <p className="text-sm text-neutral-600">New balance: {ksh(status?.balance ?? 0)}</p>
            <Button onClick={onClose}>Done</Button>
          </div>
        )}

        {phase === "failed" && (
          <div className="space-y-2 text-center py-2">
            <p className="font-semibold text-red-600">
              {status?.status === "CANCELLED"
                ? "You cancelled the payment on your phone."
                : `The payment did not go through.${status?.resultDesc ? " " + status.resultDesc : ""}`}
            </p>
            <div className="flex gap-2 justify-center">
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button
                onClick={() => {
                  setTopupId(null);
                  setError(null);
                }}
              >
                Try again
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
