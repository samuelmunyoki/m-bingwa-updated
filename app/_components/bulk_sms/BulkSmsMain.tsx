"use client";

import { useRef, useState } from "react";
import { useQuery, useMutation, useConvexAuth } from "convex/react";
import { MessageSquareText, ArrowLeft, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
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
import { VcfReport, count, ksh, newRequestId, partsFor } from "@/lib/bulkSms";
import ProvidersTab, { ProviderInfo } from "./ProvidersTab";
import ComposeTab from "./ComposeTab";
import ReviewTab from "./ReviewTab";
import TopUpDialog from "./TopUpDialog";

// Bulk SMS on the website. Same data as the phone app: the wallet, History, providers and batches
// belong to the selected phone profile (userId here is that profile's id), so both always show the
// same thing, and a change on one shows on the other.

type Tab = "providers" | "compose" | "review" | "history";

interface Batch {
  id: string;
  createdAt: number;
  route: string; // BUILTIN | TEXTSMS | BYTEWAVE
  status: string; // QUEUED | SENDING | COMPLETED | NOT_SENT_REFUNDED
  message: string;
  recipients: number;
  parts: number;
  cost: number | null; // null = own-keys route (the provider bills the user)
  refunded: number;
  delivered: number;
  failed: number;
}

interface BatchDetail extends Batch {
  failureReasons: { reason: string; count: number }[];
}

const routeName = (route: string) =>
  route === "BYTEWAVE" ? "Bytewave" : route === "TEXTSMS" ? "TextSMS" : "M-Bingwa";

const isFinished = (status: string) => status === "COMPLETED" || status === "NOT_SENT_REFUNDED";

// "Today 14:05" / "Yesterday 09:30" / "3 Dec 17:45", like the phone app
function whenLabel(createdAt: number): string {
  const then = new Date(createdAt);
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  const time = then.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(then, now)) return `Today ${time}`;
  if (sameDay(then, yesterday)) return `Yesterday ${time}`;
  return `${then.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
}

// What the user really paid for a built-in batch: the charge minus anything put back in the wallet
const paid = (b: Batch): number | null =>
  b.cost === null ? null : Math.max(0, Math.round((b.cost - b.refunded) * 100) / 100);

export default function BulkSmsMain({ userId }: { userId: string }) {
  const { isAuthenticated } = useConvexAuth();
  const arg = isAuthenticated ? { profileId: userId } : "skip";
  const wallet = useQuery(api.features.smsWeb.getWallet, arg);
  const batches = useQuery(
    api.features.smsWeb.listBatches,
    isAuthenticated ? { profileId: userId, limit: 50 } : "skip"
  ) as Batch[] | undefined;
  const providers = useQuery(api.features.smsWeb.listProviders, arg) as ProviderInfo[] | undefined;

  const [tab, setTab] = useState<Tab>("providers");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  const [topUp, setTopUp] = useState<{ open: boolean; suggested?: number }>({ open: false });

  // Compose state lives here so it survives switching tabs (and live updates never touch it)
  const [useOwnKeys, setUseOwnKeys] = useState(false);
  const [typed, setTyped] = useState<string[]>([]);
  const [vcf, setVcf] = useState<VcfReport | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // One unique code per send, kept if a send fails on a bad connection so pressing Send again can
  // never charge twice; replaced when the message, numbers or route change.
  const reqRef = useRef<{ id: string; fp: string } | null>(null);

  const deleteBatch = useMutation(api.features.smsWeb.deleteBatch);
  const sendBatch = useMutation(api.features.smsWeb.sendBatch);
  const stopBatch = useMutation(api.features.smsWeb.stopBatch);

  const activeProvider = providers?.find((p) => p.isActive);
  const recipients = Array.from(new Set([...typed, ...(vcf?.ready.map((r) => r.number) ?? [])]));
  const sourceLabel =
    typed.length > 0 && vcf ? "Typed numbers + VCF file" : vcf ? "VCF file" : typed.length > 0 ? "Typed numbers" : "—";
  const parts = partsFor(message);

  const goTo = (t: Tab) => {
    setOpenId(null);
    setTab(t);
    setSendError(null);
  };

  const doSend = async () => {
    const provider = useOwnKeys ? activeProvider?.provider : undefined;
    const fp = JSON.stringify([message, recipients, provider ?? "BUILTIN"]);
    if (!reqRef.current || reqRef.current.fp !== fp) reqRef.current = { id: newRequestId(), fp };
    setSending(true);
    setSendError(null);
    try {
      const res = await sendBatch({
        profileId: userId,
        requestId: reqRef.current.id,
        message,
        phones: recipients,
        provider,
      });
      if (!res.ok) {
        setSendError(res.error);
        return;
      }
      reqRef.current = null;
      toast.success(
        res.duplicate ? "This send was already started." : `Sending to ${count(res.recipients)} recipient(s).`
      );
      setMessage("");
      setTyped([]);
      setVcf(null);
      goTo("history");
    } catch (e: any) {
      setSendError(e?.message ?? "Could not send. Try again.");
    } finally {
      setSending(false);
    }
  };

  const doDelete = async () => {
    const id = confirmId;
    setConfirmId(null);
    if (!id) return;
    try {
      const res = await deleteBatch({ profileId: userId, batchId: id });
      if (!res.ok) {
        toast.error(res.error ?? "Could not delete this batch.");
        return;
      }
      if (openId === id) setOpenId(null);
      toast.success("Batch deleted. Your wallet and money records are not changed.");
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete this batch.");
    }
  };

  const doStop = async () => {
    const id = stopId;
    setStopId(null);
    if (!id) return;
    try {
      const res = await stopBatch({ profileId: userId, batchId: id });
      if (!res.ok) {
        toast.error(res.error ?? "Could not stop this batch.");
        return;
      }
      toast.success(
        res.cancelled ? `Stopped. ${count(res.cancelled)} number(s) were cancelled.` : "Stopped. Nothing was left to cancel."
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Could not stop this batch.");
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "providers", label: "Providers" },
    { id: "compose", label: "Compose" },
    { id: "review", label: "Review" },
    { id: "history", label: "History" },
  ];

  return (
    <div className="flex flex-1 h-full overflow-hidden px-1.5 md:px-0">
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-5 h-5 text-neutral-500" />
            <h2 className="text-lg text-neutral-600 dark:text-neutral-300 font-medium">Bulk SMS</h2>
          </div>
          <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
            <span>
              Wallet{" "}
              <span className="font-semibold text-emerald-600">{wallet ? ksh(wallet.balance) : "…"}</span>
            </span>
            <Button size="sm" variant="outline" onClick={() => setTopUp({ open: true })}>
              Top up
            </Button>
          </div>
        </div>

        <div className="flex border-b border-neutral-200 dark:border-neutral-700">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => goTo(t.id)}
              className={`flex-1 py-2 text-sm font-medium border-b-2 transition-colors ${
                tab === t.id
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-neutral-500 hover:text-neutral-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto pt-2">
          {tab === "providers" && (
            <ProvidersTab
              userId={userId}
              providers={providers}
              useOwnKeys={useOwnKeys}
              setUseOwnKeys={setUseOwnKeys}
              pricePerPart={wallet?.pricePerPart}
              onContinue={() => goTo("compose")}
              onTopUp={(suggested) => setTopUp({ open: true, suggested })}
            />
          )}
          {tab === "compose" && (
            <ComposeTab
              typed={typed}
              setTyped={setTyped}
              vcf={vcf}
              setVcf={setVcf}
              message={message}
              setMessage={setMessage}
              recipientCount={recipients.length}
              onReview={() => {
                if (useOwnKeys && !activeProvider) {
                  toast.warning("Connect a provider and choose it for sending first, or switch to M-Bingwa built-in.");
                  goTo("providers");
                } else {
                  goTo("review");
                }
              }}
            />
          )}
          {tab === "review" && (
            <ReviewTab
              useOwnKeys={useOwnKeys}
              providerLabel={activeProvider ? routeName(activeProvider.provider) : null}
              recipientCount={recipients.length}
              sourceLabel={sourceLabel}
              message={message}
              parts={parts}
              pricePerPart={wallet?.pricePerPart}
              balance={wallet?.balance}
              sending={sending}
              sendError={sendError}
              onSend={doSend}
              onBack={() => goTo("compose")}
              onTopUp={(suggested) => setTopUp({ open: true, suggested })}
            />
          )}
          {tab === "history" &&
            (openId ? (
              <BatchDetails
                userId={userId}
                batchId={openId}
                onBack={() => setOpenId(null)}
                onDelete={() => setConfirmId(openId)}
                onStop={() => setStopId(openId)}
              />
            ) : (
              <HistoryList
                batches={batches}
                spent={wallet?.spent}
                onOpen={setOpenId}
                onDelete={setConfirmId}
                onStop={setStopId}
              />
            ))}
        </div>
      </div>

      <TopUpDialog
        open={topUp.open}
        onClose={() => setTopUp({ open: false })}
        userId={userId}
        suggested={topUp.suggested}
      />

      <AlertDialog open={confirmId !== null} onOpenChange={(o: boolean) => !o && setConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this batch?</AlertDialogTitle>
            <AlertDialogDescription>
              It will be removed from your History for good. Your wallet balance and money records are not
              changed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={doDelete} className="bg-red-600 hover:bg-red-700 text-white">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={stopId !== null} onOpenChange={(o: boolean) => !o && setStopId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop sending the rest?</AlertDialogTitle>
            <AlertDialogDescription>
              Numbers not yet handed to the SMS company are cancelled (and refunded on the built-in route).
              Messages already on their way cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep sending</AlertDialogCancel>
            <AlertDialogAction onClick={doStop} className="bg-red-600 hover:bg-red-700 text-white">
              Stop
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Tile({ value, label, tone }: { value: string; label: string; tone: string }) {
  return (
    <div className="flex-1 rounded-lg border border-neutral-200 dark:border-neutral-700 px-3 py-2">
      <div className={`text-lg font-semibold ${tone}`}>{value}</div>
      <div className="text-xs text-neutral-500">{label}</div>
    </div>
  );
}

function HistoryList({
  batches,
  spent,
  onOpen,
  onDelete,
  onStop,
}: {
  batches: Batch[] | undefined;
  spent: number | undefined;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onStop: (id: string) => void;
}) {
  const delivered = (batches ?? []).reduce((s, b) => s + b.delivered, 0);
  const failed = (batches ?? []).reduce((s, b) => s + b.failed, 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-neutral-700 dark:text-neutral-200">History</h3>
        <span className="text-xs rounded-lg px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
          {batches ? batches.length : 0} batches
        </span>
      </div>

      <div className="flex gap-2">
        <Tile value={count(delivered)} label="Numbers delivered" tone="text-emerald-600" />
        <Tile value={count(failed)} label="Numbers failed" tone="text-red-600" />
        <Tile
          value={spent === undefined ? "…" : ksh(spent)}
          label="Spent (built-in)"
          tone="text-neutral-800 dark:text-neutral-100"
        />
      </div>

      {batches === undefined && <p className="text-sm text-neutral-500 text-center mt-6">Loading…</p>}
      {batches && batches.length === 0 && (
        <p className="text-sm text-neutral-500 text-center mt-6">
          No messages sent yet. Your sent batches will appear here.
        </p>
      )}

      {batches?.map((b) => {
        const own = b.cost === null;
        const finished = isFinished(b.status);
        return (
          <div
            key={b.id}
            onClick={() => onOpen(b.id)}
            className="cursor-pointer rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-neutral-500">
                {whenLabel(b.createdAt)} · {routeName(b.route)}
              </span>
              <span
                className={`text-xs rounded-full px-2 py-0.5 ${
                  finished ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                }`}
              >
                {finished ? "Completed" : "Sending"}
              </span>
            </div>
            <p className="mt-1 text-sm text-neutral-800 dark:text-neutral-100 line-clamp-2 whitespace-pre-line">
              {b.message}
            </p>
            <div className="mt-2 flex items-end justify-between gap-2">
              <div className="flex gap-4 text-xs text-neutral-600 dark:text-neutral-300">
                <span>
                  <b>{count(b.recipients)}</b> recipients
                </span>
                {own ? (
                  <span>
                    <b>{count(Math.max(0, b.recipients - b.failed))}</b> accepted
                  </span>
                ) : (
                  <span>
                    <b>{count(b.delivered)}</b> delivered
                  </span>
                )}
                <span>
                  <b>{count(b.failed)}</b> failed
                </span>
                <span>
                  <b>{own ? "Own" : ksh(paid(b) ?? 0)}</b>
                </span>
              </div>
              {finished ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:text-red-700"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(b.id);
                  }}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-red-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStop(b.id);
                  }}
                >
                  Stop
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BatchDetails({
  userId,
  batchId,
  onBack,
  onDelete,
  onStop,
}: {
  userId: string;
  batchId: string;
  onBack: () => void;
  onDelete: () => void;
  onStop: () => void;
}) {
  const detail = useQuery(api.features.smsWeb.getBatchDetail, { profileId: userId, batchId }) as
    | BatchDetail
    | null
    | undefined;

  return (
    <div className="space-y-3">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2">
        <ArrowLeft className="w-4 h-4 mr-1" /> Back to History
      </Button>

      {detail === undefined && <p className="text-sm text-neutral-500">Loading…</p>}
      {detail === null && (
        <p className="text-sm text-neutral-500">This batch is no longer available. It may have been deleted.</p>
      )}

      {detail && (
        <>
          <div className="text-xs text-neutral-500">
            {whenLabel(detail.createdAt)} · {routeName(detail.route)} ·{" "}
            {isFinished(detail.status) ? "Completed" : "Sending"}
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 text-sm whitespace-pre-line text-neutral-800 dark:text-neutral-100">
            {detail.message}
          </div>

          <div className="flex gap-2 flex-wrap">
            <Tile value={count(detail.recipients)} label="Recipients" tone="text-neutral-800 dark:text-neutral-100" />
            <Tile
              value={count(detail.cost === null ? Math.max(0, detail.recipients - detail.failed) : detail.delivered)}
              label={detail.cost === null ? "Accepted" : "Delivered"}
              tone="text-emerald-600"
            />
            <Tile value={count(detail.failed)} label="Failed" tone="text-red-600" />
            <Tile
              value={detail.cost === null ? "Own" : ksh(paid(detail) ?? 0)}
              label="Cost"
              tone="text-neutral-800 dark:text-neutral-100"
            />
          </div>
          <p className="text-xs text-neutral-500">
            {detail.cost === null
              ? "Charged to your own provider account. M-Bingwa charged nothing."
              : `${count(detail.recipients)} number(s) × ${detail.parts} part(s), charged from your wallet`}
          </p>

          <h3 className="font-semibold text-neutral-700 dark:text-neutral-200 pt-2">Why messages failed</h3>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 text-sm">
            {detail.failureReasons.length === 0 ? (
              <span className="text-neutral-500">No failures so far.</span>
            ) : (
              detail.failureReasons.map((f) => (
                <div key={f.reason} className="flex justify-between py-0.5">
                  <span>{f.reason}</span>
                  <span className="font-medium">{count(f.count)}</span>
                </div>
              ))
            )}
          </div>

          {isFinished(detail.status) ? (
            <Button variant="destructive" className="w-full" onClick={onDelete}>
              Delete this batch
            </Button>
          ) : (
            <Button variant="outline" className="w-full text-red-600" onClick={onStop}>
              Stop sending the rest
            </Button>
          )}
        </>
      )}
    </div>
  );
}
