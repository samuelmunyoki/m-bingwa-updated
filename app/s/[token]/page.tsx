"use client";

// Public "stop promo messages" page, reached from the link at the end of a Promo SMS. No login.
import { useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";

export default function StopPromoPage() {
  const { token } = useParams<{ token: string }>();
  const status = useQuery(api.features.promoSms.getStopStatus, { token });
  const stop = useMutation(api.features.promoSms.stopByToken);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // A button rather than stopping on open: link previews must not stop anyone by accident.
  const onStop = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await stop({ token });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-sm w-full text-center space-y-4">
        <h1 className="text-2xl font-semibold text-neutral-800">M-Bingwa</h1>
        {!status ? (
          <p className="text-neutral-500">Loading...</p>
        ) : !status.found ? (
          <p className="text-neutral-700">This link is not valid.</p>
        ) : status.stopped ? (
          <p className="text-neutral-700">
            Done. You will no longer get promo messages from M-Bingwa. Codes and reminders still arrive.
          </p>
        ) : (
          <>
            <p className="text-neutral-700">Don&apos;t want promo messages from M-Bingwa?</p>
            <Button disabled={busy} onClick={onStop}>
              Stop promo messages
            </Button>
            {failed && <p className="text-sm text-red-600">That did not work. Please try again.</p>}
          </>
        )}
      </div>
    </main>
  );
}
