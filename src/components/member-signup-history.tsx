"use client";

import Link from "next/link";
import { useState } from "react";

import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import type { SignupRow } from "@/lib/members/signup-history";

const groups = { all: "ทั้งหมด", event: "การแข่งขัน", lesson: "การเรียน" };

/** Rows before "ดูทั้งหมด". */
const FIRST = 5;

/** The list of "ประวัติการสมัคร", newest first. The page around it brings the title and the frame. */
export function SignupHistory({ rows }: { rows: SignupRow[] }) {
  const [group, setGroup] = useState<keyof typeof groups>("all");
  const [open, setOpen] = useState(false);
  const both = rows.some((row) => row.group === "event") && rows.some((row) => row.group === "lesson");
  const matching = group === "all" ? rows : rows.filter((row) => row.group === group);
  const shown = open ? matching : matching.slice(0, FIRST);

  return (
    <div data-signup-history>
      {both ? (
        <div aria-label="เลือกประเภทที่แสดง" className="mb-4 flex flex-wrap gap-2" role="group">
          {(Object.keys(groups) as (keyof typeof groups)[]).map((key) => (
            <button
              aria-pressed={group === key}
              className={`inline-flex h-11 shrink-0 items-center justify-center rounded-full border px-4 text-base font-medium transition ${
                group === key ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-white text-ink hover:border-brand-600/50"
              }`}
              key={key}
              onClick={() => setGroup(key)}
              type="button"
            >
              {groups[key]}
            </button>
          ))}
        </div>
      ) : null}
      <p aria-live="polite" className="sr-only">
        แสดง {shown.length} จาก {matching.length} รายการ
      </p>
      <ul className="divide-y divide-line">
        {shown.map((row) => (
          <li className="py-3 first:pt-0 last:pb-0" data-signup={row.id} key={row.id}>
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 break-words text-base font-semibold text-ink">{row.title}</p>
              <StatusBadge tone={row.state.tone}>{row.state.label}</StatusBadge>
            </div>
            <p className="mt-0.5 text-sm text-ink-muted">{[row.kind, row.signedUp].filter(Boolean).join(" · ")}</p>
            {row.detail ? <p className="text-sm text-ink-muted">{row.detail}</p> : null}
            {row.outcome ? <p className="mt-1 text-sm font-semibold tabular-nums text-ink">{row.outcome}</p> : null}
            {row.note ? <p className="mt-1 text-sm text-ink">{row.note}</p> : null}
            {row.link ? (
              <Link className="inline-flex min-h-11 items-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={row.link.href}>
                {row.link.label}
                <span className="sr-only"> {row.title}</span>
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {matching.length > FIRST ? (
        <button aria-expanded={open} className={`${buttonClass("secondary", "md")} mt-3 w-full sm:w-auto`} onClick={() => setOpen(!open)} type="button">
          {open ? "แสดงน้อยลง" : `ดูทั้งหมด ${matching.length} รายการ`}
        </button>
      ) : null}
    </div>
  );
}
