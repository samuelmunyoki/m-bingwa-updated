"use client";

// Revenue page tabs: how many users are in each group, and who they are.
import React, { useState } from "react";
import { cn } from "@/lib/utils";

export interface UserRow {
  id: string;
  name: string;
  phone: string;
  endDate: string;
  tokens: number;
  group: "days" | "tokens" | "none";
}

type Tab = "all" | UserRow["group"];

const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "Total Users" },
  { value: "days", label: "Active Days" },
  { value: "tokens", label: "Tokens Only" },
  { value: "none", label: "No Access" },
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
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(tab === t.value ? null : t.value)}
            aria-pressed={tab === t.value}
            className={cn(
              "flex flex-col items-start rounded-xl px-3 py-2 text-left transition-colors",
              tab === t.value
                ? "bg-neutral-800 dark:bg-neutral-100 text-white dark:text-neutral-900"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700"
            )}
          >
            <span className="text-xs font-medium">{t.label}</span>
            <span className="text-xl font-bold">{users ? inTab(t.value).length : "—"}</span>
          </button>
        ))}
      </div>

      {tab && (
        <div className="mt-3 flex flex-col gap-2">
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
