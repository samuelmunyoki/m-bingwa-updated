"use client";
import React, { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast, Toaster } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

// Offer Time Configs — website twin of the app's OfferTimeConfigsPage. Pairs two offers that
// share a price and rotate by time of day (or schedules a single offer to be disabled outside
// its own window). The phone does the actual switching (it enables/disables the offers on
// schedule); this page only creates/edits/deletes the configs, same data the phone syncs.
// Rules mirror the app's saveTimeConfig/OfferTimeConfigForm so both sides accept the same input.

type Kind = "NORMAL" | "PATTERN";
type KindB = Kind | "NONE";

type Bundle = {
  _id: string;
  offerName: string;
  price: number;
  status: "available" | "disabled";
  isPatternOffer?: boolean;
  isSafAppOffer?: boolean;
};

type TimeConfig = {
  _id: string;
  userId: string;
  price: number;
  isEnabled: boolean;
  variantAKind: Kind;
  variantAStartTime: string;
  variantAEndTime: string;
  variantABundleId?: string;
  variantAServerOfferId?: string;
  variantAPatternSnapshotJson?: string;
  variantBKind: KindB;
  variantBStartTime: string;
  variantBEndTime: string;
  variantBBundleId?: string;
  variantBServerOfferId?: string;
  variantBPatternSnapshotJson?: string;
};

// ── Time helpers — the app stores "hh:mm am/pm" (e.g. "02:30 pm"); <input type="time"> uses
// 24-hour "HH:mm". Convert at the edges only.
function to12h(time24: string): string {
  if (!/^\d{2}:\d{2}$/.test(time24)) return "";
  const [h, m] = time24.split(":").map(Number);
  const period = h < 12 ? "am" : "pm";
  const displayHour = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${String(displayHour).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function to24h(time12: string): string {
  const match = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(time12.trim());
  if (!match) return "";
  let h = Number(match[1]);
  const m = Number(match[2]);
  const pm = match[3].toLowerCase() === "pm";
  if (h === 12) h = 0;
  if (pm) h += 12;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function toMinutes(time12: string): number | null {
  const t = to24h(time12);
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function isWithin(start12: string, end12: string, nowMin: number): boolean {
  const start = toMinutes(start12);
  const end = toMinutes(end12);
  if (start === null || end === null) return false;
  return start <= end ? nowMin >= start && nowMin < end : nowMin >= start || nowMin < end;
}

function segments(start12: string, end12: string): [number, number][] | null {
  const start = toMinutes(start12);
  const end = toMinutes(end12);
  if (start === null || end === null) return null;
  if (start === end) return [];
  return start < end ? [[start, end]] : [[start, 1440], [0, end]];
}

function windowsOverlap(aS: string, aE: string, bS: string, bE: string): boolean {
  const a = segments(aS, aE);
  const b = segments(bS, bE);
  if (!a || !b) return false;
  return a.some(([as, ae]) => b.some(([bs, be]) => as < be && bs < ae));
}

// "A", "B" or "NONE" — same decision the phone makes (OfferTimeWindow.decideWinner).
function decideWinner(c: TimeConfig, nowMin: number): "A" | "B" | "NONE" {
  if (isWithin(c.variantAStartTime, c.variantAEndTime, nowMin)) return "A";
  if (c.variantBKind === "NONE") return "NONE";
  if (isWithin(c.variantBStartTime, c.variantBEndTime, nowMin)) return "B";
  return "NONE";
}

const selectClass =
  "w-full rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-neutral-300";
const timeClass =
  "w-full rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-neutral-300";

export default function TimeConfigsMain({ userId, onBack }: { userId: string; onBack?: () => void }) {
  const configs = useQuery(api.features.offerTimeConfigs.getOfferTimeConfigs, { userId }) as
    | TimeConfig[]
    | undefined;
  const bundles = useQuery(api.features.bundles.getAllBundles, { userId }) as Bundle[] | undefined;
  const deleteConfig = useMutation(api.features.offerTimeConfigs.deleteOfferTimeConfigFromAPI);
  const toggleStatus = useMutation(api.features.bundles.toggleBundleStatus);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TimeConfig | null>(null);

  const nowDate = new Date();
  const nowMin = nowDate.getHours() * 60 + nowDate.getMinutes();
  const bundleName = (id: string | undefined, price: number) =>
    (id && bundles?.find((b) => b._id === id)?.offerName) || `Ksh ${price} offer`;

  // Fail-closed, same as the phone: disable both offers before removing the pairing so nothing
  // is left live that wasn't explicitly re-enabled.
  const handleDelete = async (c: TimeConfig) => {
    if (!window.confirm("Delete this Time Config? Both of its offers will be disabled.")) return;
    try {
      const ids = [c.variantABundleId, c.variantBBundleId].filter((x): x is string => !!x);
      for (const id of ids) {
        const b = bundles?.find((x) => x._id === id);
        if (b && b.status !== "disabled") {
          await toggleStatus({ id: id as any, userId });
        }
      }
      await deleteConfig({ id: c._id, userId });
      toast.success("Time Config deleted");
    } catch (e: any) {
      toast.error(typeof e?.data === "string" ? e.data : e?.message ?? "Could not delete the Time Config.");
    }
  };

  return (
    <div className="flex flex-1 h-full overflow-hidden px-1.5 md:px-0">
      <Toaster richColors position="top-right" />
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-4 overflow-hidden">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold text-neutral-700 dark:text-neutral-200">
              Offer Time Configs
            </h2>
            <p className="text-sm text-neutral-400">
              Pair two offers with the same price and choose when each one is on. The phone switches
              them automatically.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onBack && (
              <Button variant="default" onClick={onBack}>
                Back to Offers
              </Button>
            )}
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              New Time Config
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
          {configs === undefined && <p className="text-sm text-neutral-400">Loading...</p>}
          {configs?.length === 0 && (
            <p className="text-sm text-neutral-400">No Time Configs yet.</p>
          )}
          {configs?.map((c) => {
            const winner = decideWinner(c, nowMin);
            return (
              <div
                key={c._id}
                className="rounded-lg border border-neutral-200 dark:border-neutral-700 p-4 flex flex-col gap-2"
              >
                <div className="font-semibold text-neutral-700 dark:text-neutral-200">
                  Ksh {Math.trunc(c.price)}
                </div>
                <VariantRow
                  label={bundleName(c.variantABundleId, c.price)}
                  window={`${c.variantAStartTime} – ${c.variantAEndTime}`}
                  active={winner === "A"}
                />
                {c.variantBKind === "NONE" ? (
                  <p className="text-xs text-neutral-400">Disabled outside this window</p>
                ) : (
                  <>
                    <VariantRow
                      label={bundleName(c.variantBBundleId, c.price)}
                      window={`${c.variantBStartTime} – ${c.variantBEndTime}`}
                      active={winner === "B"}
                    />
                    {winner === "NONE" && (
                      <p className="text-xs text-neutral-400">
                        No offer active right now — outside both windows
                      </p>
                    )}
                  </>
                )}
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditing(c);
                      setFormOpen(true);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-red-500"
                    onClick={() => handleDelete(c)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {formOpen && (
        <TimeConfigForm
          key={editing?._id ?? "new"}
          userId={userId}
          existing={editing}
          configs={configs ?? []}
          bundles={bundles ?? []}
          onClose={() => setFormOpen(false)}
        />
      )}
    </div>
  );
}

function VariantRow({ label, window, active }: { label: string; window: string; active: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-neutral-700 dark:text-neutral-200 truncate">{label}</span>
        {active && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-700">
            Active now
          </span>
        )}
      </div>
      <span className="text-xs text-neutral-400 whitespace-nowrap">{window}</span>
    </div>
  );
}

type Variant = { kind: Kind; bundleId: string; start: string; end: string };

function TimeConfigForm({
  userId,
  existing,
  configs,
  bundles,
  onClose,
}: {
  userId: string;
  existing: TimeConfig | null;
  configs: TimeConfig[];
  bundles: Bundle[];
  onClose: () => void;
}) {
  const createConfig = useMutation(api.features.offerTimeConfigs.createOfferTimeConfigFromAPI);
  const updateConfig = useMutation(api.features.offerTimeConfigs.updateOfferTimeConfigFromAPI);

  const [a, setA] = useState<Variant>({
    kind: existing?.variantAKind ?? "NORMAL",
    bundleId: existing?.variantABundleId ?? "",
    start: existing ? to24h(existing.variantAStartTime) : "",
    end: existing ? to24h(existing.variantAEndTime) : "",
  });
  const [pair, setPair] = useState<boolean>(existing ? existing.variantBKind !== "NONE" : true);
  const [b, setB] = useState<Variant>({
    kind: existing && existing.variantBKind !== "NONE" ? existing.variantBKind : "NORMAL",
    bundleId: existing?.variantBBundleId ?? "",
    start: existing ? to24h(existing.variantBStartTime) : "",
    end: existing ? to24h(existing.variantBEndTime) : "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Offers already used by ANOTHER config can't be picked again (same as the app).
  const claimed = new Set(
    configs
      .filter((c) => c._id !== existing?._id)
      .flatMap((c) => [c.variantABundleId, c.variantBBundleId])
      .filter((x): x is string => !!x)
  );

  const pool = (kind: Kind) =>
    bundles.filter((x) => (kind === "PATTERN" ? !!x.isPatternOffer : !x.isPatternOffer));

  const aBundle = bundles.find((x) => x._id === a.bundleId);
  const lockedPrice = aBundle?.price;

  const aOptions = pool(a.kind).filter((x) => !claimed.has(x._id));
  const bOptions = pool(b.kind).filter(
    (x) =>
      (lockedPrice === undefined || Math.trunc(x.price) === Math.trunc(lockedPrice)) &&
      x._id !== a.bundleId &&
      !claimed.has(x._id)
  );

  const label = (x: Bundle) => `${x.offerName} (Ksh ${Math.trunc(x.price)})${x.isSafAppOffer ? " · SafApp" : ""}`;

  const save = async () => {
    const bBundle = bundles.find((x) => x._id === b.bundleId);
    const aS = to12h(a.start);
    const aE = to12h(a.end);
    const bS = to12h(b.start);
    const bE = to12h(b.end);

    let msg: string | null = null;
    if (!aBundle) msg = "Pick Variant A's offer";
    else if (!aS || !aE) msg = "Set Variant A's start and end time";
    else if (aS === aE) msg = "Start and end time can't be the same";
    else if (pair && !bBundle) msg = "Pick Variant B's offer";
    else if (pair && bBundle && Math.trunc(aBundle.price) !== Math.trunc(bBundle.price))
      msg = "Both variants must share the same price";
    else if (pair && (!bS || !bE)) msg = "Set Variant B's start and end time";
    else if (pair && bS === bE) msg = "Start and end time can't be the same";
    else if (pair && windowsOverlap(aS, aE, bS, bE))
      msg =
        "Variant A and B's time windows overlap — pick times that don't cover the same period. Gaps between them are fine.";
    else if (
      configs.some((c) => c._id !== existing?._id && Math.trunc(c.price) === Math.trunc(aBundle.price))
    )
      msg = "This price/offer is already part of another Time Config";
    if (msg) {
      setError(msg);
      return;
    }

    const payload = {
      userId,
      price: aBundle!.price,
      isEnabled: existing?.isEnabled ?? true,
      variantAKind: a.kind,
      variantAStartTime: aS,
      variantAEndTime: aE,
      variantABundleId: a.bundleId,
      variantAServerOfferId: existing?.variantAServerOfferId,
      variantAPatternSnapshotJson: existing?.variantAPatternSnapshotJson,
      variantBKind: (pair ? b.kind : "NONE") as KindB,
      variantBStartTime: pair ? bS : "",
      variantBEndTime: pair ? bE : "",
      variantBBundleId: pair ? b.bundleId : undefined,
      variantBServerOfferId: pair ? existing?.variantBServerOfferId : undefined,
      variantBPatternSnapshotJson: pair ? existing?.variantBPatternSnapshotJson : undefined,
    };

    setSaving(true);
    try {
      const res = existing
        ? await updateConfig({ id: existing._id, ...payload })
        : await createConfig(payload);
      if (res.status === "success") {
        toast.success("Time Config saved");
        onClose();
      } else {
        setError(res.message ?? "Failed to save");
      }
    } catch (e: any) {
      setError(e?.message ?? "Failed to save");
    }
    setSaving(false);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit Time Config" : "New Time Config"}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <VariantEditor
            title="Variant A"
            v={a}
            options={aOptions}
            label={label}
            onChange={(v) => {
              setA(v);
              setError(null);
            }}
          />

          <div className="flex items-center gap-2">
            <Switch
              checked={pair}
              onCheckedChange={(v) => {
                setPair(v);
                setError(null);
              }}
            />
            <Label>Pair with another offer</Label>
          </div>
          {!pair && (
            <p className="text-xs text-neutral-400">
              This offer will simply be disabled outside its own window — no second offer takes over.
            </p>
          )}

          {pair && (
            <>
              <p className="text-xs text-neutral-400">
                {lockedPrice !== undefined
                  ? `Must match Variant A's price: Ksh ${Math.trunc(lockedPrice)}. Times just can't overlap Variant A's — a gap between them is fine.`
                  : "Pick Variant A first"}
              </p>
              <VariantEditor
                title="Variant B"
                v={b}
                options={bOptions}
                label={label}
                onChange={(v) => {
                  setB(v);
                  setError(null);
                }}
              />
            </>
          )}

          {error && (
            <div className="rounded-md bg-red-50 text-red-600 text-sm p-3">{error}</div>
          )}

          <Button onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save Time Config"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function VariantEditor({
  title,
  v,
  options,
  label,
  onChange,
}: {
  title: string;
  v: Variant;
  options: Bundle[];
  label: (b: Bundle) => string;
  onChange: (v: Variant) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label className="font-medium">{title}</Label>
      <div className="flex gap-4 text-sm text-neutral-700 dark:text-neutral-200">
        <label className="flex items-center gap-1.5">
          <input
            type="radio"
            checked={v.kind === "NORMAL"}
            onChange={() => onChange({ ...v, kind: "NORMAL", bundleId: "" })}
          />
          Normal offer
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="radio"
            checked={v.kind === "PATTERN"}
            onChange={() => onChange({ ...v, kind: "PATTERN", bundleId: "" })}
          />
          Smart offer
        </label>
      </div>
      <select
        className={selectClass}
        value={v.bundleId}
        onChange={(e) => onChange({ ...v, bundleId: e.target.value })}
      >
        <option value="">{options.length === 0 ? "No matching offers" : "Select offer"}</option>
        {options.map((o) => (
          <option key={o._id} value={o._id}>
            {label(o)}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2">
        <div>
          <span className="text-[10px] text-neutral-400">Start</span>
          <input
            type="time"
            className={timeClass}
            value={v.start}
            onChange={(e) => onChange({ ...v, start: e.target.value })}
          />
        </div>
        <div>
          <span className="text-[10px] text-neutral-400">End</span>
          <input
            type="time"
            className={timeClass}
            value={v.end}
            onChange={(e) => onChange({ ...v, end: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}
