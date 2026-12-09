"use client";

// Auto Retry settings for one offer — same labels, limits and defaults as the Android app.
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Minus, Plus } from "lucide-react";
import { toast } from "sonner";

type RetryBundle = {
  _id: Id<"bundles">;
  userId: string;
  offerName: string;
  autoRetryEnabled?: boolean;
  numberOfRetries?: number;
  retryIntervalMinutes?: number;
  timeoutSeconds?: number;
  autoRetryConnectionProblems?: boolean;
};

function Stepper({ value, onChange, min, max }: { value: number; onChange: (v: number) => void; min: number; max: number }) {
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus className="h-4 w-4" />
      </Button>
      <span className="w-10 text-center text-sm font-semibold">{value}</span>
      <Button type="button" variant="outline" size="icon" className="h-8 w-8" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  );
}

export function AutoRetryModal({
  bundle,
  allBundleIds,
  onClose,
}: {
  bundle: RetryBundle;
  allBundleIds: Id<"bundles">[];
  onClose: () => void;
}) {
  const [enabled, setEnabled] = useState(bundle.autoRetryEnabled ?? true);
  const [retries, setRetries] = useState(bundle.numberOfRetries ?? 1);
  const [intervalMinutes, setIntervalMinutes] = useState(bundle.retryIntervalMinutes ?? 2);
  const [timeoutSeconds, setTimeoutSeconds] = useState(bundle.timeoutSeconds ?? 40);
  const [connectionProblems, setConnectionProblems] = useState(bundle.autoRetryConnectionProblems ?? true);
  const [isSaving, setIsSaving] = useState(false);

  const setBundleRetrySettings = useMutation(api.features.bundles.setBundleRetrySettings);

  const save = async (ids: Id<"bundles">[]) => {
    setIsSaving(true);
    try {
      await setBundleRetrySettings({
        userId: bundle.userId,
        items: ids.map((bundleId) => ({
          bundleId,
          autoRetryEnabled: enabled,
          numberOfRetries: retries,
          retryIntervalMinutes: intervalMinutes,
          timeoutSeconds,
          autoRetryConnectionProblems: connectionProblems,
        })),
      });
      toast.success(ids.length === 1 ? "Retry settings saved" : `Retry settings saved for ${ids.length} offers`);
      onClose();
    } catch (e: any) {
      toast.error(typeof e?.data === "string" ? e.data : "Could not save the retry settings.");
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={true} onOpenChange={onClose}>
      <DialogContent className="rounded-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Auto Retry — {bundle.offerName}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Label>Auto Retry</Label>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>

          {enabled && (
            <>
              <div className="flex items-center justify-between">
                <Label className="text-muted-foreground">Number of Retries</Label>
                <Stepper value={retries} onChange={setRetries} min={1} max={10} />
              </div>
              <div className="flex items-center justify-between">
                <Label className="text-muted-foreground">Retry Intervals (minutes)</Label>
                <Stepper value={intervalMinutes} onChange={setIntervalMinutes} min={1} max={60} />
              </div>

              <div className="pt-4 space-y-4">
                <div className="flex items-center justify-between">
                  <Label className="text-muted-foreground">USSD Timeout (seconds)</Label>
                  <Stepper value={timeoutSeconds} onChange={setTimeoutSeconds} min={10} max={120} />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Retry connection problems</Label>
                  <Switch checked={connectionProblems} onCheckedChange={setConnectionProblems} />
                </div>
              </div>
            </>
          )}

          <Button className="w-full" disabled={isSaving} onClick={() => save([bundle._id])}>
            {isSaving ? "Saving..." : "Save"}
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={isSaving}
            onClick={() => {
              if (window.confirm(`Use these retry settings for all ${allBundleIds.length} offers?`)) {
                save(allBundleIds);
              }
            }}
          >
            Apply to all offers
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
