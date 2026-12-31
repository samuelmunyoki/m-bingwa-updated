"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Loader2, Phone, Smartphone, BadgeCheck, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const EMPTY = {
  name: "",
  headline: "Buy airtime instantly",
  description: "",
  phone: "",
  buttonText: "Get Airtime",
  link: "",
};

const FIELDS: { key: keyof typeof EMPTY; label: string; placeholder: string }[] = [
  { key: "name", label: "Partner name", placeholder: "e.g. Jane's Airtime" },
  { key: "headline", label: "Headline", placeholder: "Buy airtime instantly" },
  { key: "description", label: "Short description", placeholder: "What the partner offers" },
  { key: "phone", label: "Phone number (optional)", placeholder: "e.g. 0712345678" },
  { key: "buttonText", label: "Button text", placeholder: "Get Airtime" },
  { key: "link", label: "Link to the partner's app", placeholder: "https://..." },
];

const errorText = (error: any) =>
  String(error?.message ?? error).match(/Error: (.+?)(\n| at |$)/)?.[1] ?? "Something went wrong";

export default function AirtimePartnerMain({ userId }: { userId: string }) {
  const partner = useQuery(api.features.airtimePartner.get, {});
  const save = useMutation(api.features.airtimePartner.save);
  const setEnabled = useMutation(api.features.airtimePartner.setEnabled);
  const generateUploadUrl = useMutation(api.features.airtimePartner.generateUploadUrl);

  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const loaded = useRef(false);

  // Fill the form once; later live updates (e.g. the switch) must not wipe unsaved typing.
  useEffect(() => {
    if (!partner || loaded.current) return;
    loaded.current = true;
    const { name, headline, description, phone, buttonText, link } = partner;
    setForm({ name, headline, description, phone, buttonText, link });
  }, [partner]);

  useEffect(() => {
    if (!file) return setFilePreview(null);
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const banner = filePreview ?? (removeBanner ? null : partner?.bannerUrl ?? null);

  const clearFile = () => {
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      let bannerStorageId: Id<"_storage"> | undefined;
      if (file) {
        const uploadUrl = await generateUploadUrl({ requestingUserId: userId });
        const result = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!result.ok) throw new Error("Upload failed");
        bannerStorageId = (await result.json()).storageId;
      }
      await save({ requestingUserId: userId, ...form, bannerStorageId, removeBanner });
      clearFile();
      setRemoveBanner(false);
      toast.success("Partner details saved");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (enabled: boolean) => {
    setIsToggling(true);
    try {
      await setEnabled({ requestingUserId: userId, enabled });
      toast.success(enabled ? "Partner is now shown in the app" : "App is back to Coming Soon");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setIsToggling(false);
    }
  };

  const inputClass = "text-sm dark:bg-neutral-800 dark:border-neutral-700 dark:text-white";

  return (
    <div className="flex flex-1 h-full overflow-hidden px-1.5 md:px-0">
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-4 overflow-hidden">
        <h2 className="text-lg text-neutral-600 dark:text-neutral-300 font-medium">
          Airtime Partner
        </h2>

        <ScrollArea className="flex-1 -mx-1 px-1">
          <div className="max-w-4xl pb-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/20 p-4">
                <div>
                  <p className="text-sm font-medium text-neutral-700 dark:text-neutral-200">Show partner in the app</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {partner?.enabled ? "On: users see the partner" : "Off: users see Coming Soon"}
                  </p>
                </div>
                <Switch
                  checked={partner?.enabled ?? false}
                  disabled={isToggling || partner === undefined}
                  onCheckedChange={handleToggle}
                />
              </div>

              {FIELDS.map(({ key, label, placeholder }) => (
                <div key={key} className="space-y-1">
                  <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{label}</p>
                  <Input
                    value={form[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                    placeholder={placeholder}
                    className={inputClass}
                  />
                </div>
              ))}

              <div className="space-y-1">
                <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Banner picture (optional, replaces the green card)
                </p>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setRemoveBanner(false);
                  }}
                  className="block text-xs text-neutral-500 dark:text-neutral-400"
                />
                {banner && (
                  <button
                    type="button"
                    className="text-xs text-red-500 hover:underline"
                    onClick={() => {
                      if (file) clearFile();
                      else setRemoveBanner(true);
                    }}
                  >
                    Remove picture
                  </button>
                )}
              </div>

              <Button size="sm" disabled={isSaving || partner === undefined} onClick={handleSave}>
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
              </Button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Preview in the app</p>
              <div className="w-full max-w-[320px] rounded-3xl border border-neutral-700 bg-neutral-950 p-4 space-y-4">
                {banner ? (
                  <img src={banner} alt="Partner banner" className="w-full rounded-2xl" />
                ) : (
                  <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-800 p-5 text-white space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-white/20 p-2">
                        <Smartphone className="h-5 w-5" />
                      </span>
                      <span className="text-sm font-medium">{form.name || "Partner name"}</span>
                    </div>
                    <p className="text-xl font-bold uppercase leading-tight">{form.headline}</p>
                    <p className="text-xs text-white/80">{form.description || "Short description"}</p>
                  </div>
                )}
                {banner && (
                  <div className="rounded-2xl border border-emerald-500/35 bg-neutral-900 p-4 space-y-2.5">
                    <div className="flex items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-emerald-800 text-lg font-bold text-white">
                        {form.name.trim().charAt(0).toUpperCase() || "P"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white break-words">{form.name || "Partner name"}</p>
                        <p className="flex items-center gap-1 text-[11px] text-emerald-400">
                          <BadgeCheck className="h-3.5 w-3.5" /> Official M-Bingwa partner
                        </p>
                      </div>
                    </div>
                    {form.headline && (
                      <p className="text-lg font-bold leading-snug text-white break-words">{form.headline}</p>
                    )}
                    {form.description && (
                      <p className="text-xs leading-relaxed text-neutral-400 break-words">{form.description}</p>
                    )}
                  </div>
                )}
                <div className="space-y-1 text-xs text-neutral-300">
                  {!banner && (
                    <p className="flex items-center gap-2">
                      <BadgeCheck className="h-4 w-4 text-emerald-400" /> Official M-Bingwa partner
                    </p>
                  )}
                </div>
                {form.phone && (
                  <div className="flex items-center gap-3 rounded-2xl border-2 border-emerald-500 bg-emerald-500/10 p-3.5">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <Phone className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] text-neutral-400">Tap to call</p>
                      <p className="text-xl font-bold tracking-wide text-white break-all">{form.phone}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-white">
                  {form.buttonText || "Get Airtime"} <ArrowRight className="h-4 w-4" />
                </div>
                <p className="text-center text-[11px] text-neutral-500">Opens the partner&apos;s app</p>
              </div>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
