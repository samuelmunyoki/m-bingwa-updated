"use client";

import { useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  Ban,
  Bookmark,
  CheckCircle2,
  Clock,
  History,
  MessageSquare,
  PenLine,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { MAX_PARTS, count, partsFor } from "@/lib/bulkSms";

const DEFAULT_MESSAGE =
  "M-Bingwa: Sell bundles on autopilot! Orders are dialled when M-Pesa lands, failed ones retried. " +
  "Plus scheduling, your own online Store, Bridge to other phones, Bulk SMS, auto-replies, Blacklist and Stats. " +
  "Come back today: m-bingwa.com";

// The server adds this to every message, with each person's own code in place of the X's.
const STOP_LINE = "\nStop: m-bingwa.com/s/XXXXXXXX";

const card = "rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-4";
const cardTitle = "text-sm font-semibold text-neutral-700 dark:text-neutral-200 flex items-center gap-2";
const chip =
  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed";

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" });

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase() || "?";

type Tab = "write" | "history" | "people";
type Which = "delivered" | "failed" | "waiting";

const TONES = {
  green: "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800",
  blue: "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800",
  purple: "bg-purple-50 dark:bg-purple-950/30 border-purple-200 dark:border-purple-800",
  orange: "bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800",
  red: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800",
  amber: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800",
};

function StatCard({ title, value, sub, icon, tone }: {
  title: string; value: string; sub: string; icon: React.ReactNode; tone: keyof typeof TONES;
}) {
  return (
    <div className={cn("flex flex-col gap-1 p-4 rounded-2xl border", TONES[tone])}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">{title}</span>
        <span className="opacity-70">{icon}</span>
      </div>
      <span className="text-2xl font-bold text-neutral-800 dark:text-neutral-100">{value}</span>
      <span className="text-xs text-neutral-400">{sub}</span>
    </div>
  );
}

function Person({ name, phone, note, children }: {
  name: string; phone: string; note?: string; children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800 text-[11px] font-semibold text-neutral-500 dark:text-neutral-300">
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-neutral-700 dark:text-neutral-200">{name || "No name"}</p>
        <p className="text-xs text-neutral-400 tabular-nums">{phone}</p>
        {note && <p className="text-xs text-neutral-500">{note}</p>}
      </div>
      {children}
    </div>
  );
}

const personList = "overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800";

function SendNumbers({ sendId, which }: { sendId: Id<"promoSends">; which: Which }) {
  const rows = useQuery(api.features.promoSms.getSendNumbers, { sendId, which });
  if (!rows) return <p className="text-sm text-neutral-400">Loading...</p>;
  if (rows.length === 0) return <p className="text-sm text-neutral-400">No numbers to show. They are kept for 90 days.</p>;
  return (
    <div className={cn(personList, "max-h-72 rounded-xl border border-neutral-200 dark:border-neutral-700 px-3")}>
      {rows.map((r) => (
        <Person key={r.phone} name={r.name} phone={r.phone} note={r.note} />
      ))}
    </div>
  );
}

// Confirm box for sending again to one send's failed numbers.
function ResendDialog({ sendId, parts, busy, onClose, onConfirm }: {
  sendId: Id<"promoSends">; parts: number; busy: boolean; onClose: () => void; onConfirm: (requestId: string) => void;
}) {
  const total = useQuery(api.features.promoSms.getResendCount, { sendId });
  // One ID per opening, so a double tap cannot send twice.
  const [requestId] = useState(() => crypto.randomUUID());
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-2xl bg-white dark:bg-neutral-900">
        <DialogHeader>
          <DialogTitle>Send again to failed numbers</DialogTitle>
          <DialogDescription>
            {total === undefined ? (
              "Counting..."
            ) : (
              <>
                The same message goes to <b>{count(total)}</b> failed numbers, {parts} SMS each ={" "}
                <b>{count(total * parts)} SMS</b>. People who now have access or are on Don&apos;t send to are left out.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-neutral-500">
          Check your SMS credit first. A number marked &quot;Result unknown&quot; may already have the message.
        </p>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !total} onClick={() => onConfirm(requestId)}>
            Yes, send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PromoSmsMain() {
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.features.promoSms.getOverview, isAuthenticated ? {} : "skip");
  const sendTest = useMutation(api.features.promoSms.sendTest);
  const sendToNoAccess = useMutation(api.features.promoSms.sendToNoAccess);
  const resendFailed = useMutation(api.features.promoSms.resendFailed);
  const stopSend = useMutation(api.features.promoSms.stopSend);
  const setStopped = useMutation(api.features.promoSms.setStopped);
  const saveMessage = useMutation(api.features.promoSms.saveMessage);

  const [tab, setTab] = useState<Tab>("write");
  // null until the admin types or picks a message; until then the box shows the saved one.
  const [draft, setMessage] = useState<string | null>(null);
  const saved = data?.savedMessage ?? null;
  const message = draft ?? saved ?? DEFAULT_MESSAGE;
  const [openList, setOpenList] = useState<{ id: string; which: Which } | null>(null);
  const [resend, setResend] = useState<{ id: string; message: string } | null>(null);
  const [testPhone, setTestPhone] = useState<string | null>(null);
  const [blockPhone, setBlockPhone] = useState("");
  const [search, setSearch] = useState("");
  // Set while the confirm box is open; one ID per confirmation, so a double tap cannot send twice.
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const parts = partsFor(message.trim() + STOP_LINE);
  const tooLong = parts > MAX_PARTS;
  const canSend = !!data && !!message.trim() && !tooLong && !busy;
  const phone = testPhone ?? data?.myPhone ?? "";
  const latest = data?.history.find((h) => !h.isTest);
  const term = search.trim().toLowerCase();
  // "0712..." typed in the search box also finds "254712...".
  const phoneTerm = term.replace(/\s/g, "").replace(/^0/, "254");
  const shown = (data?.recipients ?? []).filter(
    (r) => !term || r.name.toLowerCase().includes(term) || r.phone.includes(phoneTerm)
  );

  const run = async (work: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await work();
      setNotice(r.ok ? { ok: true, text: success } : { ok: false, text: r.error ?? "That did not work." });
      return r.ok;
    } catch {
      setNotice({ ok: false, text: "That did not work. Check your connection and try again." });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pick = (text: string) => {
    setMessage(text);
    setRequestId(null);
  };

  const tabs: { value: Tab; label: string; icon: React.ReactNode }[] = [
    { value: "write", label: "New message", icon: <PenLine className="h-3.5 w-3.5" /> },
    { value: "history", label: "History", icon: <History className="h-3.5 w-3.5" /> },
    { value: "people", label: "People", icon: <Users className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex flex-1 h-full overflow-hidden px-1.5 md:px-0">
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg text-neutral-600 dark:text-neutral-300 font-medium flex items-center gap-2">
              <MessageSquare className="h-5 w-5" /> Promo SMS
            </h2>
            <p className="text-xs text-neutral-400">Bring back users who have no days or tokens</p>
          </div>
          <div className="flex gap-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 p-1">
            {tabs.map((t) => (
              <button
                key={t.value}
                onClick={() => setTab(t.value)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
                  tab === t.value
                    ? "bg-neutral-800 dark:bg-neutral-100 text-white dark:text-neutral-900 shadow"
                    : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                )}
              >
                {t.icon} {t.label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm",
              notice.ok
                ? cn(TONES.green, "text-green-700 dark:text-green-400")
                : cn(TONES.red, "text-red-700 dark:text-red-400")
            )}
          >
            <span>{notice.text}</span>
            <button className="text-xs underline" onClick={() => setNotice(null)}>
              Close
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto pb-6">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatCard
                title="Will get it"
                value={data ? count(data.willReceive) : "—"}
                sub={data ? `of ${count(data.noAccess)} with no access` : "Loading..."}
                icon={<Users className="h-4 w-4 text-green-600" />}
                tone="green"
              />
              <StatCard
                title="Last delivered"
                value={latest ? count(latest.delivered) : "—"}
                sub={latest ? `of ${count(latest.recipients)} on the latest send` : "Nothing sent yet"}
                icon={<CheckCircle2 className="h-4 w-4 text-blue-600" />}
                tone="blue"
              />
              <StatCard
                title="Came back"
                value={latest ? count(latest.cameBack ?? 0) : "—"}
                sub="now have days or tokens"
                icon={<UserCheck className="h-4 w-4 text-purple-600" />}
                tone="purple"
              />
              <StatCard
                title="Don't send"
                value={data ? count(data.stopped.length) : "—"}
                sub="numbers that are left out"
                icon={<Ban className="h-4 w-4 text-orange-600" />}
                tone="orange"
              />
            </div>

            {tab === "write" && (
              <div className="grid gap-4 lg:grid-cols-5">
                <section className={cn(card, "lg:col-span-3 flex flex-col gap-3")}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className={cardTitle}>
                      <PenLine className="h-4 w-4" /> Your message
                    </h3>
                    <div className="flex flex-wrap gap-1">
                      <button className={chip} disabled={message === DEFAULT_MESSAGE} onClick={() => pick(DEFAULT_MESSAGE)}>
                        <Sparkles className="h-3.5 w-3.5" /> Use original message
                      </button>
                      {saved !== null && (
                        <button className={chip} disabled={message.trim() === saved} onClick={() => pick(saved)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Use my saved message
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    value={message}
                    onChange={(e) => pick(e.target.value)}
                    rows={8}
                    className="w-full flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800/50 p-3 text-sm leading-relaxed text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-green-400"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1.5 text-[11px] text-neutral-500">
                      <span className="rounded-full bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5">
                        {count(message.trim().length + STOP_LINE.length)} characters
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5",
                          tooLong ? "bg-red-100 text-red-700" : "bg-neutral-100 dark:bg-neutral-800"
                        )}
                      >
                        {parts} SMS each{tooLong && " · too long"}
                      </span>
                    </div>
                    <button
                      className={chip}
                      disabled={!canSend || message.trim() === saved}
                      onClick={() => run(() => saveMessage({ message }), "Message saved.")}
                    >
                      <Bookmark className="h-3.5 w-3.5" /> {message.trim() === saved ? "Saved" : "Save message"}
                    </button>
                  </div>
                </section>

                <div className="lg:col-span-2 flex flex-col gap-4">
                  <section className={cn(card, "flex flex-col gap-3")}>
                    <h3 className={cardTitle}>
                      <Smartphone className="h-4 w-4" /> How it arrives
                    </h3>
                    <div className="rounded-2xl bg-neutral-100 dark:bg-neutral-800 p-3">
                      <p className="mb-2 text-center text-xs font-semibold text-neutral-500">M-Bingwa</p>
                      <div className="max-h-56 overflow-y-auto rounded-2xl rounded-tl-sm bg-white dark:bg-neutral-700 px-3 py-2 text-sm whitespace-pre-wrap break-words text-neutral-700 dark:text-neutral-100 shadow-sm">
                        {message.trim()}
                        {"\n"}
                        <span className="text-blue-600 dark:text-blue-400">Stop: m-bingwa.com/s/…</span>
                      </div>
                    </div>
                  </section>

                  <section className={cn(card, "flex flex-col gap-3")}>
                    <h3 className={cardTitle}>
                      <Send className="h-4 w-4" /> Send
                    </h3>
                    <div className="flex gap-2">
                      <Input type="tel" placeholder="e.g. 0712 345 678" value={phone} onChange={(e) => setTestPhone(e.target.value)} />
                      <Button
                        variant="outline"
                        disabled={!canSend || !phone.trim()}
                        onClick={() =>
                          run(() => sendTest({ message, phone, requestId: crypto.randomUUID() }), "Test sent. Check your phone.")
                        }
                      >
                        Send test
                      </Button>
                    </div>
                    <Button
                      className="w-full bg-green-600 text-white hover:bg-green-700"
                      disabled={!canSend || !data?.willReceive}
                      onClick={() => {
                        // Hold the text still, so another admin saving cannot change it before "Yes, send".
                        setMessage(message);
                        setRequestId(crypto.randomUUID());
                      }}
                    >
                      <Send className="mr-2 h-4 w-4" /> Review and send
                    </Button>
                  </section>
                </div>
              </div>
            )}

            {tab === "history" && (
              <div className="flex flex-col gap-3">
                {!data && <p className="text-sm text-neutral-400">Loading...</p>}
                {data?.history.length === 0 && (
                  <p className={cn(card, "py-10 text-center text-sm text-neutral-400")}>Nothing sent yet.</p>
                )}
                {data?.history.map((h) => {
                  const sending = h.status === "QUEUED" || h.status === "SENDING";
                  const waiting = Math.max(0, h.recipients - h.delivered - h.failed);
                  const percent = (n: number) => (h.recipients ? `${(n / h.recipients) * 100}%` : "0%");
                  const tiles = [
                    { which: "delivered", total: h.delivered, label: "Delivered", tone: "green", icon: <CheckCircle2 className="h-4 w-4 text-green-600" /> },
                    { which: "failed", total: h.failed, label: "Failed", tone: "red", icon: <XCircle className="h-4 w-4 text-red-600" /> },
                    { which: "waiting", total: waiting, label: "No report yet", tone: "amber", icon: <Clock className="h-4 w-4 text-amber-600" /> },
                  ] as const;
                  return (
                    <article key={h.id} className={cn(card, "flex flex-col gap-3")}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 font-semibold",
                              sending
                                ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
                                : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                            )}
                          >
                            {sending ? "Sending..." : "Finished"}
                          </span>
                          {h.isTest && (
                            <span className="rounded-full bg-purple-100 dark:bg-purple-900/40 px-2 py-0.5 font-semibold text-purple-700 dark:text-purple-300">
                              Test
                            </span>
                          )}
                          {h.isResend && (
                            <span className="rounded-full bg-orange-100 dark:bg-orange-900/40 px-2 py-0.5 font-semibold text-orange-700 dark:text-orange-300">
                              Sent again to failed
                            </span>
                          )}
                          <span className="text-neutral-400">
                            {when(h.createdAt)} · {count(h.recipients)} sent to
                          </span>
                        </div>
                        {sending && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => run(() => stopSend({ sendId: h.id as Id<"promoSends"> }), "Stopping.")}
                          >
                            Stop
                          </Button>
                        )}
                      </div>

                      <p className="rounded-xl bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 text-sm whitespace-pre-wrap break-words text-neutral-700 dark:text-neutral-200">
                        {h.message}
                      </p>

                      <div className="flex h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                        <span className="bg-green-500" style={{ width: percent(h.delivered) }} />
                        <span className="bg-red-500" style={{ width: percent(h.failed) }} />
                      </div>

                      <div className={cn("grid grid-cols-2 gap-2", h.cameBack !== null ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
                        {tiles.map((t) => {
                          const open = openList?.id === h.id && openList.which === t.which;
                          return (
                            <button
                              key={t.which}
                              disabled={t.total === 0}
                              aria-pressed={open}
                              onClick={() => setOpenList(open ? null : { id: h.id, which: t.which })}
                              className={cn(
                                "rounded-xl border px-3 py-2 text-left transition-shadow enabled:hover:shadow-md disabled:opacity-60",
                                TONES[t.tone],
                                open && "ring-2 ring-neutral-400 shadow-md"
                              )}
                            >
                              <span className="flex items-center justify-between">
                                <span className="text-lg font-bold text-neutral-800 dark:text-neutral-100">{count(t.total)}</span>
                                {t.icon}
                              </span>
                              <span className="text-xs text-neutral-500">
                                {t.label}
                                {t.total > 0 && (open ? " · hide" : " · view")}
                              </span>
                            </button>
                          );
                        })}
                        {h.cameBack !== null && (
                          <div className={cn("rounded-xl border px-3 py-2", TONES.purple)}>
                            <span className="flex items-center justify-between">
                              <span className="text-lg font-bold text-neutral-800 dark:text-neutral-100">{count(h.cameBack)}</span>
                              <UserCheck className="h-4 w-4 text-purple-600" />
                            </span>
                            <span className="text-xs text-neutral-500">Now have days or tokens</span>
                          </div>
                        )}
                      </div>

                      {openList?.id === h.id && <SendNumbers sendId={h.id as Id<"promoSends">} which={openList.which} />}

                      {!h.isTest && !sending && h.failed > 0 && (
                        <div className="flex justify-end">
                          {h.retriedAt ? (
                            <span className="text-xs text-neutral-400">Failed numbers sent again on {when(h.retriedAt)}</span>
                          ) : (
                            <button className={chip} disabled={busy} onClick={() => setResend({ id: h.id, message: h.message })}>
                              <RotateCcw className="h-3.5 w-3.5" /> Send again to failed
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {tab === "people" && (
              <div className="grid gap-4 lg:grid-cols-2">
                <section className={cn(card, "flex flex-col gap-3")}>
                  <h3 className={cardTitle}>
                    <Users className="h-4 w-4" /> Who gets it{data && ` (${count(data.willReceive)})`}
                  </h3>
                  {data && (
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-neutral-500">
                      <span>Left out:</span>
                      {[
                        [data.skipped.badNumber, "no usable number"],
                        [data.skipped.suspended, "suspended"],
                        [data.skipped.hasAccess, "number also has access"],
                        [data.skipped.stopped, "don't send"],
                        [data.skipped.repeated, "repeated number"],
                      ].map(([n, label]) => (
                        <span key={label} className="rounded-full bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5">
                          {n} {label}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                    <Input
                      className="pl-9"
                      placeholder="Search name or number"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <div className={cn(personList, "max-h-96")}>
                    {shown.map((r) => (
                      <Person key={r.phone} name={r.name} phone={r.phone}>
                        <button
                          className={chip}
                          disabled={busy}
                          onClick={() =>
                            run(() => setStopped({ phone: r.phone, stopped: true }), `${r.phone} added to Don't send to.`)
                          }
                        >
                          <Ban className="h-3.5 w-3.5" /> Don&apos;t send
                        </button>
                      </Person>
                    ))}
                    {data && shown.length === 0 && <p className="py-6 text-center text-sm text-neutral-400">Nobody found.</p>}
                    {!data && <p className="py-6 text-center text-sm text-neutral-400">Loading...</p>}
                  </div>
                </section>

                <section className={cn(card, "flex flex-col gap-3 self-start")}>
                  <h3 className={cardTitle}>
                    <Ban className="h-4 w-4" /> Don&apos;t send to
                  </h3>
                  <div className="flex gap-2">
                    <Input type="tel" placeholder="Add a number" value={blockPhone} onChange={(e) => setBlockPhone(e.target.value)} />
                    <Button
                      variant="outline"
                      disabled={busy || !blockPhone.trim()}
                      onClick={async () => {
                        await run(() => setStopped({ phone: blockPhone, stopped: true }), "Number added.");
                        setBlockPhone("");
                      }}
                    >
                      Add
                    </Button>
                  </div>
                  <div className={cn(personList, "max-h-96")}>
                    {data?.stopped.map((s) => (
                      <div key={s.phone} className="flex items-center justify-between gap-2 py-2">
                        <div>
                          <p className="text-sm text-neutral-700 dark:text-neutral-200 tabular-nums">{s.phone}</p>
                          <p className="text-xs text-neutral-400">since {when(s.stoppedAt)}</p>
                        </div>
                        <button
                          className={chip}
                          onClick={() => run(() => setStopped({ phone: s.phone, stopped: false }), "Number removed.")}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    {data?.stopped.length === 0 && (
                      <p className="py-6 text-center text-sm text-neutral-400">No numbers here.</p>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      </div>

      {requestId && data && (
        <Dialog open onOpenChange={(open) => !open && !busy && setRequestId(null)}>
          <DialogContent className="max-w-md rounded-2xl bg-white dark:bg-neutral-900">
            <DialogHeader>
              <DialogTitle>Send this promo?</DialogTitle>
              <DialogDescription>
                Send to <b>{count(data.willReceive)}</b> people, {parts} SMS each ={" "}
                <b>{count(data.willReceive * parts)} SMS</b> from your system SMS account.
              </DialogDescription>
            </DialogHeader>
            <p className="text-xs text-neutral-500">Your login codes and reminders use the same account, so check it has enough credit.</p>
            {latest && <p className="text-sm text-red-600 font-medium">You last sent a promo on {when(latest.createdAt)}.</p>}
            <DialogFooter className="gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setRequestId(null)}>
                Cancel
              </Button>
              <Button
                disabled={!canSend}
                onClick={async () => {
                  const ok = await run(() => sendToNoAccess({ message, requestId }), "Sending started.");
                  setRequestId(null);
                  if (ok) setTab("history");
                }}
              >
                Yes, send
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {resend && (
        <ResendDialog
          sendId={resend.id as Id<"promoSends">}
          parts={partsFor(resend.message + STOP_LINE)}
          busy={busy}
          onClose={() => !busy && setResend(null)}
          onConfirm={async (id) => {
            await run(() => resendFailed({ sendId: resend.id as Id<"promoSends">, requestId: id }), "Sending started.");
            setResend(null);
          }}
        />
      )}
    </div>
  );
}
