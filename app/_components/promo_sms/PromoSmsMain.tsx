"use client";

import { useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MessageSquare } from "lucide-react";
import { MAX_PARTS, count, partsFor } from "@/lib/bulkSms";

const DEFAULT_MESSAGE =
  "M-Bingwa: Sell bundles on autopilot! Orders are dialled when M-Pesa lands, failed ones retried. " +
  "Plus scheduling, your own online Store, Bridge to other phones, Bulk SMS, auto-replies, Blacklist and Stats. " +
  "Come back today: m-bingwa.com";

// The server adds this to every message, with each person's own code in place of the X's.
const STOP_LINE = "\nStop: m-bingwa.com/s/XXXXXXXX";

const box = "rounded-lg border border-neutral-200 dark:border-neutral-700 p-3 space-y-2";
const heading = "font-semibold text-neutral-700 dark:text-neutral-200";

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" });

type Which = "delivered" | "failed" | "waiting";

function SendNumbers({ sendId, which }: { sendId: Id<"promoSends">; which: Which }) {
  const rows = useQuery(api.features.promoSms.getSendNumbers, { sendId, which });
  if (!rows) return <p className="text-sm text-neutral-400">Loading...</p>;
  if (rows.length === 0) return <p className="text-sm text-neutral-400">No numbers to show. They are kept for 90 days.</p>;
  return (
    <div className="max-h-72 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-700 rounded-md bg-neutral-50 dark:bg-neutral-800/50 px-2">
      {rows.map((r) => (
        <div key={r.phone} className="py-1.5">
          <div className="flex justify-between gap-2">
            <span className="flex-1 truncate text-neutral-700 dark:text-neutral-200">{r.name || "No name"}</span>
            <span className="text-neutral-500 tabular-nums">{r.phone}</span>
          </div>
          {r.note && <p className="text-xs text-neutral-500">{r.note}</p>}
        </div>
      ))}
    </div>
  );
}

export default function PromoSmsMain() {
  const { isAuthenticated } = useConvexAuth();
  const data = useQuery(api.features.promoSms.getOverview, isAuthenticated ? {} : "skip");
  const sendTest = useMutation(api.features.promoSms.sendTest);
  const sendToNoAccess = useMutation(api.features.promoSms.sendToNoAccess);
  const stopSend = useMutation(api.features.promoSms.stopSend);
  const setStopped = useMutation(api.features.promoSms.setStopped);

  const saveMessage = useMutation(api.features.promoSms.saveMessage);

  // null until the admin types or picks a message; until then the box shows the saved one.
  const [draft, setMessage] = useState<string | null>(null);
  const saved = data?.savedMessage ?? null;
  const message = draft ?? saved ?? DEFAULT_MESSAGE;
  const [openList, setOpenList] = useState<{ id: string; which: Which } | null>(null);
  const [testPhone, setTestPhone] = useState<string | null>(null);
  const [blockPhone, setBlockPhone] = useState("");
  const [showList, setShowList] = useState(false);
  const [search, setSearch] = useState("");
  // Set while the confirm box is open; one ID per confirmation, so a double tap cannot send twice.
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const parts = partsFor(message.trim() + STOP_LINE);
  const tooLong = parts > MAX_PARTS;
  const canSend = !!data && !!message.trim() && !tooLong && !busy;
  const phone = testPhone ?? data?.myPhone ?? "";
  const lastReal = data?.history.find((h) => !h.isTest);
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
    } catch {
      setNotice({ ok: false, text: "That did not work. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 h-full overflow-hidden px-1.5 md:px-0">
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-4 overflow-hidden">
        <h2 className="text-lg text-neutral-600 dark:text-neutral-300 font-medium flex items-center gap-2">
          <MessageSquare className="h-5 w-5" /> Promo SMS
        </h2>

        <div className="flex-1 overflow-y-auto space-y-4 pb-6">
          <section className={box}>
            <h3 className={heading}>Who gets it</h3>
            {data ? (
              <>
                <p className="text-sm text-neutral-700 dark:text-neutral-200">
                  <b>{count(data.willReceive)}</b> of {count(data.noAccess)} users with no access will get it.
                </p>
                <p className="text-xs text-neutral-500">
                  Left out: {data.skipped.badNumber} no usable number · {data.skipped.suspended} suspended ·{" "}
                  {data.skipped.hasAccess} number also has access · {data.skipped.stopped} don&apos;t send ·{" "}
                  {data.skipped.repeated} repeated number
                </p>
                <Button variant="outline" size="sm" onClick={() => setShowList(!showList)}>
                  {showList ? "Hide numbers" : "Show numbers"}
                </Button>
                {showList && (
                  <div className="space-y-2">
                    <Input placeholder="Search name or number" value={search} onChange={(e) => setSearch(e.target.value)} />
                    <div className="max-h-80 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-700">
                      {shown.map((r) => (
                        <div key={r.phone} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                          <span className="flex-1 truncate text-neutral-700 dark:text-neutral-200">{r.name || "No name"}</span>
                          <span className="text-neutral-500 tabular-nums">{r.phone}</span>
                          <button
                            className="text-xs text-red-600 underline whitespace-nowrap"
                            disabled={busy}
                            onClick={() =>
                              run(() => setStopped({ phone: r.phone, stopped: true }), `${r.phone} added to Don't send to.`)
                            }
                          >
                            Don&apos;t send
                          </button>
                        </div>
                      ))}
                      {shown.length === 0 && <p className="py-2 text-sm text-neutral-400">Nobody found.</p>}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-neutral-400">Loading...</p>
            )}
          </section>

          <section className={box}>
            <h3 className={heading}>Message</h3>
            <textarea
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setRequestId(null);
              }}
              rows={6}
              className="w-full rounded-md border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900 p-2 text-sm"
            />
            <p className="text-xs text-neutral-500">
              Sent as M-Bingwa. A stop link is added at the end: <b>Stop: m-bingwa.com/s/…</b>
              <br />
              {count(message.trim().length + STOP_LINE.length)} characters with the link · {parts} SMS part
              {parts === 1 ? "" : "s"} each
            </p>
            {tooLong && <p className="text-sm text-red-600 font-medium">This message is too long.</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={!canSend || message.trim() === saved}
                onClick={() => run(() => saveMessage({ message }), "Message saved.")}
              >
                {message.trim() === saved ? "Saved" : "Save message"}
              </Button>
              {message !== DEFAULT_MESSAGE && (
                <button
                  className="text-xs text-blue-600 underline"
                  onClick={() => {
                    setMessage(DEFAULT_MESSAGE);
                    setRequestId(null);
                  }}
                >
                  Use original message
                </button>
              )}
              {saved !== null && message.trim() !== saved && (
                <button
                  className="text-xs text-blue-600 underline"
                  onClick={() => {
                    setMessage(saved);
                    setRequestId(null);
                  }}
                >
                  Use my saved message
                </button>
              )}
            </div>
          </section>

          <section className={box}>
            <h3 className={heading}>Test first</h3>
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
          </section>

          {requestId && data ? (
            <section className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
              <p className="text-sm text-neutral-800 dark:text-neutral-100">
                Send to <b>{count(data.willReceive)}</b> people, {parts} SMS each ={" "}
                <b>{count(data.willReceive * parts)} SMS</b> from your system SMS account. Your login codes and reminders use
                the same account, so check it has enough credit.
              </p>
              {lastReal && <p className="text-sm text-red-600 font-medium">You last sent a promo on {when(lastReal.createdAt)}.</p>}
              <div className="flex gap-2">
                <Button
                  disabled={!canSend}
                  onClick={async () => {
                    await run(() => sendToNoAccess({ message, requestId }), "Sending started. Results appear below.");
                    setRequestId(null);
                  }}
                >
                  Yes, send
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setRequestId(null)}>
                  Cancel
                </Button>
              </div>
            </section>
          ) : (
            <Button
              disabled={!canSend || !data?.willReceive}
              onClick={() => {
                // Hold the text still, so another admin saving cannot change it before "Yes, send".
                setMessage(message);
                setRequestId(crypto.randomUUID());
              }}
            >
              Review and send
            </Button>
          )}

          {notice && <p className={`text-sm ${notice.ok ? "text-emerald-600" : "text-red-600"}`}>{notice.text}</p>}

          <section className={box}>
            <h3 className={heading}>History</h3>
            {data?.history.length === 0 && <p className="text-sm text-neutral-400">Nothing sent yet.</p>}
            {data?.history.map((h) => {
              const sending = h.status === "QUEUED" || h.status === "SENDING";
              return (
                <div key={h.id} className="border-t border-neutral-200 dark:border-neutral-700 pt-2 text-sm space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-500 text-xs">
                      {when(h.createdAt)}
                      {h.isTest && " · Test"} · {sending ? "Sending..." : "Finished"}
                    </span>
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
                  <p className="text-neutral-700 dark:text-neutral-200 whitespace-pre-wrap break-words">{h.message}</p>
                  <p className="text-xs text-neutral-500">
                    {count(h.recipients)} sent to
                    {(
                      [
                        ["delivered", h.delivered, "delivered"],
                        ["failed", h.failed, "failed"],
                        ["waiting", Math.max(0, h.recipients - h.delivered - h.failed), "no report yet"],
                      ] as const
                    ).map(([which, total, label]) => (
                      <span key={which}>
                        {" · "}
                        <button
                          className={`underline disabled:no-underline ${
                            openList?.id === h.id && openList.which === which ? "font-bold" : ""
                          }`}
                          disabled={total === 0}
                          onClick={() =>
                            setOpenList(openList?.id === h.id && openList.which === which ? null : { id: h.id, which })
                          }
                        >
                          {count(total)} {label}
                        </button>
                      </span>
                    ))}
                    {h.cameBack !== null && (
                      <>
                        {" · "}
                        <b className="text-emerald-600">{count(h.cameBack)} now have days or tokens</b>
                      </>
                    )}
                  </p>
                  {openList?.id === h.id && <SendNumbers sendId={h.id as Id<"promoSends">} which={openList.which} />}
                </div>
              );
            })}
          </section>

          <section className={box}>
            <h3 className={heading}>Don&apos;t send to</h3>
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
            {data?.stopped.map((s) => (
              <div key={s.phone} className="flex items-center justify-between text-sm">
                <span className="text-neutral-700 dark:text-neutral-200">
                  {s.phone} <span className="text-xs text-neutral-400">since {when(s.stoppedAt)}</span>
                </span>
                <button
                  className="text-xs text-red-600 underline"
                  onClick={() => run(() => setStopped({ phone: s.phone, stopped: false }), "Number removed.")}
                >
                  Remove
                </button>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
