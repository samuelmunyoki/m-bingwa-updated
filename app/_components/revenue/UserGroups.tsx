"use client";

// Revenue page tabs: how many users are in each group, and who they are.
import React, { useState } from "react";
import { cn } from "@/lib/utils";
import { Users, CalendarCheck, Coins, UserX } from "lucide-react";

export interface UserRow {
  id: string;
  name: string;
  phone: string;
  endDate: string;
  tokens: number;
  group: "days" | "tokens" | "none";
}

type Tab = "all" | UserRow["group"];

// Same look as the money cards above them: tinted background, matching border, icon.
const TABS: { value: Tab; label: string; icon: React.ReactNode; card: string; ring: string }[] = [
  {
    value: "all",
    label: "Total Users",
    icon: <Users className="h-4 w-4 text-indigo-600" />,
    card: "bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800",
    ring: "ring-indigo-400",
  },
  {
    value: "days",
    label: "Active Days",
    icon: <CalendarCheck className="h-4 w-4 text-green-600" />,
    card: "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800",
    ring: "ring-green-400",
  },
  {
    value: "tokens",
    label: "Tokens Only",
    icon: <Coins className="h-4 w-4 text-amber-600" />,
    card: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800",
    ring: "ring-amber-400",
  },
  {
    value: "none",
    label: "No Access",
    icon: <UserX className="h-4 w-4 text-red-600" />,
    card: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800",
    ring: "ring-red-400",
  },
];

export function UserGroups({ users }: { users: UserRow[] | undefined }) {
  // Clicking the open tab again closes the list.
  const [tab, setTab] = useState<Tab | null>(null);
  const [search, setSearch] = useState("");

  const inTab = (t: Tab) => (users ?? []).filter((u) => t === "all" || u.group === t);

  const term = search.trim().toLowerCase();
  const rows = tab
    ? inTab(tab)
        .filter((u) => !term || u.name.toLowerCase().includes(term) || u.phone.includes(term))
        // Active days: ending soonest first. Others: most recently ended first.
        .sort((a, b) =>
          tab === "all"
            ? a.name.localeCompare(b.name)
            : tab === "days"
              ? a.endDate.localeCompare(b.endDate)
              : b.endDate.localeCompare(a.endDate)
        )
    : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(tab === t.value ? null : t.value)}
            aria-pressed={tab === t.value}
            className={cn(
              "flex flex-col gap-2 p-4 rounded-2xl border text-left transition-shadow hover:shadow-md",
              t.card,
              tab === t.value && cn("ring-2 shadow-md", t.ring)
            )}
          >
            <span className="flex w-full items-center justify-between">
              <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wide">{t.label}</span>
              <span className="opacity-70">{t.icon}</span>
            </span>
            <span className="text-2xl font-bold text-neutral-800 dark:text-neutral-100">
              {users ? inTab(t.value).length : "—"}
            </span>
          </button>
        ))}
      </div>

      {tab && (
        <div className="flex flex-col gap-2 rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-4">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone..."
            className="w-full max-w-sm rounded-lg border border-neutral-200 dark:border-neutral-700 bg-transparent px-3 py-1.5 text-sm text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-neutral-300"
          />
          <div className="max-h-96 overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
            <table className="w-full text-xs text-neutral-700 dark:text-neutral-200">
              <thead className="sticky top-0 bg-neutral-100 dark:bg-neutral-800 text-left">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Days end date</th>
                  <th className="px-3 py-2 text-right">Tokens</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="border-t border-neutral-100 dark:border-neutral-800">
                    <td className="px-3 py-1.5">{u.name}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{u.phone || "—"}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{u.endDate || "—"}</td>
                    <td className="px-3 py-1.5 text-right">{u.tokens}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-neutral-400">No users found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
