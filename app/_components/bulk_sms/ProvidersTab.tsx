"use client";

import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ksh } from "@/lib/bulkSms";

export type ProviderName = "TEXTSMS" | "BYTEWAVE";
export interface ProviderInfo {
  provider: ProviderName;
  maskedKey: string;
  senderId: string;
  isActive: boolean;
}

const PROVIDERS: {
  id: ProviderName;
  label: string;
  fields: { key: "apiKey" | "partnerId" | "senderId"; label: string; placeholder: string; secret?: boolean }[];
}[] = [
  {
    id: "BYTEWAVE",
    label: "Bytewave",
    fields: [
      { key: "apiKey", label: "API Token", placeholder: "Paste token", secret: true },
      { key: "senderId", label: "Sender ID", placeholder: "e.g. MYSHOP" },
    ],
  },
  {
    id: "TEXTSMS",
    label: "TextSMS",
    fields: [
      { key: "apiKey", label: "API Key", placeholder: "Paste key", secret: true },
      { key: "partnerId", label: "Partner ID", placeholder: "e.g. 12345" },
      { key: "senderId", label: "Sender ID", placeholder: "e.g. MYSHOP" },
    ],
  },
];

export default function ProvidersTab({
  userId,
  providers,
  useOwnKeys,
  setUseOwnKeys,
  pricePerPart,
  onContinue,
  onTopUp,
}: {
  userId: string;
  providers: ProviderInfo[] | undefined;
  useOwnKeys: boolean;
  setUseOwnKeys: (v: boolean) => void;
  pricePerPart: number | undefined;
  onContinue: () => void;
  onTopUp: (suggested?: number) => void;
}) {
  const connect = useAction(api.features.smsWebActions.connectProvider);
  const switchProvider = useMutation(api.features.smsWeb.useProvider);
  const disconnect = useMutation(api.features.smsWeb.disconnectProvider);

  const [editing, setEditing] = useState<ProviderName | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<ProviderName | null>(null);

  const active = providers?.find((p) => p.isActive);
  const routeOk = !useOwnKeys || !!active;

  const open = (id: ProviderName) => {
    setEditing(id);
    setForm({});
    setError(null);
  };

  const save = async (id: ProviderName) => {
    const cfg = PROVIDERS.find((p) => p.id === id)!;
    for (const f of cfg.fields) {
      if (!form[f.key]?.trim()) {
        setError("Fill in every field to continue.");
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const res = await connect({
        profileId: userId,
        provider: id,
        apiKey: form.apiKey ?? "",
        partnerId: form.partnerId,
        senderId: form.senderId ?? "",
      });
      if (!res.success) {
        setError(res.error ?? "The provider rejected these keys. Check them and try again.");
        return;
      }
      toast.success(`${cfg.label} connected and ready to use.`);
      setEditing(null);
      setForm({});
    } catch (e: any) {
      setError(e?.message ?? "Could not save the keys. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex rounded-lg border border-neutral-200 dark:border-neutral-700 overflow-hidden text-sm">
        {[
          { label: "M-Bingwa built-in", own: false },
          { label: "My own API keys", own: true },
        ].map((o) => (
          <button
            key={o.label}
            onClick={() => setUseOwnKeys(o.own)}
            className={`flex-1 py-2 font-medium transition-colors ${
              useOwnKeys === o.own
                ? "bg-emerald-600 text-white"
                : "bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {!useOwnKeys ? (
        <div className="rounded-lg border border-emerald-500 p-3 space-y-1">
          <div className="flex items-end justify-between">
            <span className="font-semibold text-neutral-800 dark:text-neutral-100">M-Bingwa SMS</span>
            <span className="text-emerald-600">
              <span className="text-xl font-bold">{pricePerPart === undefined ? "…" : ksh(pricePerPart)}</span>
              <span className="text-xs text-neutral-500"> /SMS</span>
            </span>
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            No setup. Messages go out through M-Bingwa&apos;s own SMS service and are charged from your wallet per
            SMS part (160 characters). Sender ID: TechEagle.
          </p>
          <Button size="sm" variant="outline" className="w-full mt-1" onClick={() => onTopUp(500)}>
            Top up wallet
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Connect your own SMS account. Once it is connected, you compose and send exactly like the built-in route.
            The only difference is that your provider bills you.
          </p>
          {PROVIDERS.map((cfg) => {
            const info = providers?.find((p) => p.provider === cfg.id);
            return (
              <div key={cfg.id} className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-neutral-800 dark:text-neutral-100">{cfg.label}</span>
                  {info?.isActive && (
                    <span className="text-xs rounded-full px-2 py-0.5 bg-emerald-100 text-emerald-700">In use</span>
                  )}
                  {info && !info.isActive && (
                    <span className="text-xs rounded-full px-2 py-0.5 bg-neutral-100 text-neutral-600">Connected</span>
                  )}
                </div>

                {info && editing !== cfg.id && (
                  <>
                    <div className="text-sm text-neutral-600 dark:text-neutral-300">
                      Key {info.maskedKey} · Sender ID {info.senderId}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {!info.isActive && (
                        <Button
                          size="sm"
                          onClick={async () => {
                            try {
                              const r = await switchProvider({ profileId: userId, provider: cfg.id });
                              if (!r.ok) toast.error(r.error ?? "Could not switch.");
                            } catch (e: any) {
                              toast.error(e?.message ?? "Could not switch.");
                            }
                          }}
                        >
                          Use this for sending
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => open(cfg.id)}>
                        Update keys
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600"
                        onClick={() => setConfirmDisconnect(cfg.id)}
                      >
                        Disconnect
                      </Button>
                    </div>
                  </>
                )}

                {!info && editing !== cfg.id && (
                  <Button size="sm" variant="outline" className="w-full" onClick={() => open(cfg.id)}>
                    Connect API keys
                  </Button>
                )}

                {editing === cfg.id && (
                  <div className="space-y-2">
                    {cfg.fields.map((f) => (
                      <div key={f.key}>
                        <label className="text-xs text-neutral-500">{f.label}</label>
                        <Input
                          type={f.secret ? "password" : "text"}
                          autoComplete="off"
                          placeholder={f.placeholder}
                          value={form[f.key] ?? ""}
                          onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                        />
                      </div>
                    ))}
                    {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
                    <p className="text-xs text-neutral-500">
                      Your keys are tested with {cfg.label}, then stored encrypted. They are never shown again.
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={busy} onClick={() => save(cfg.id)}>
                        {busy ? "Testing keys…" : "Test and save"}
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <p className="text-xs text-neutral-500">
            You pay the provider directly at your own rates. M-Bingwa charges nothing on this route.
          </p>
        </>
      )}

      <Button className="w-full" disabled={!routeOk} onClick={onContinue}>
        Continue to compose
      </Button>
      {!routeOk && (
        <p className="text-sm text-amber-600">
          Connect Bytewave or TextSMS and tap &quot;Use this for sending&quot;, or switch to M-Bingwa built-in.
        </p>
      )}

      <AlertDialog open={confirmDisconnect !== null} onOpenChange={(o: boolean) => !o && setConfirmDisconnect(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Disconnect {PROVIDERS.find((p) => p.id === confirmDisconnect)?.label}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your saved keys are removed from M-Bingwa. You can connect them again any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={async () => {
                const id = confirmDisconnect;
                setConfirmDisconnect(null);
                if (!id) return;
                try {
                  await disconnect({ profileId: userId, provider: id });
                  toast.success("Disconnected.");
                } catch (e: any) {
                  toast.error(e?.message ?? "Could not disconnect.");
                }
              }}
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
