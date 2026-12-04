"use client";

import { CalendarDays, CheckCircle2, Copy, MapPin, UserCheck } from "lucide-react";
import { useState } from "react";

import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateLong } from "@/lib/display";
import { hh69FormatConfirmedAt, hh69RoundTime } from "@/lib/hh69/public";
import { hh69SessionsText, hh69WeekdayName } from "@/lib/hh69/series";

export type Hh69DoneItem = {
  capacity: number;
  coach: string;
  ends_at: string;
  location: string;
  queueNo: number;
  roundId: string;
  starts_at: string;
  /** Bangkok date of every session of the group (absent in records saved before weekly courses). */
  sessions?: string[];
};

/** What step 5 shows, also kept in localStorage so a reload still shows the booking ref. */
export type Hh69DoneRecord = {
  cohortTitle: string;
  confirmedAt: string;
  items: Hh69DoneItem[];
  name: string;
  preview: boolean;
  ref: string;
};

function weeklyDates(item: Hh69DoneItem) {
  return Array.isArray(item.sessions) && item.sessions.length ? item.sessions.map((date) => ({ date })) : null;
}

/** "ทุกวันจันทร์ 16:30–17:30 น." for a class group ("จันทร์ 5 มกราคม 2570 16:30–17:30 น." for an old saved record). */
function itemWhen(item: Hh69DoneItem) {
  return `${weeklyDates(item) ? `ทุก${hh69WeekdayName(item.starts_at)}` : formatThaiDateLong(item.starts_at)} ${hh69RoundTime(item)}`;
}

export function hh69DoneText(record: Hh69DoneRecord, pageTitle: string) {
  return [
    pageTitle,
    record.cohortTitle,
    `เลขที่การจอง ${record.ref}`,
    `ผู้สมัคร ${record.name}`,
    ...record.items.map((item, index) => {
      const dates = weeklyDates(item);
      return `กลุ่มที่ ${index + 1}: ${itemWhen(item)} · ${item.coach}${item.location ? ` · ${item.location}` : ""}${dates ? ` · ${hh69SessionsText(dates)}` : ""} · ผู้สมัครลำดับที่ ${item.queueNo} จาก ${item.capacity}`;
    }),
    `ยืนยันเมื่อ ${hh69FormatConfirmedAt(record.confirmedAt)}`,
  ].join("\n");
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the old way (some in-app browsers block the Clipboard API).
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Step 5 เสร็จสิ้น: booking ref, each round with the queue number, confirmed time, copy button. */
export function Hh69Done({ onStartOver, pageTitle, record }: { onStartOver: () => void; pageTitle: string; record: Hh69DoneRecord }) {
  const [copied, setCopied] = useState<"idle" | "ok" | "failed">("idle");

  return (
    <div className="grid gap-5">
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden="true" />
        <p className="mt-2 text-h3 font-semibold text-success">สมัครสำเร็จ</p>
        <p className="mt-3 text-sm font-medium text-ink-muted">เลขที่การจอง</p>
        <p className="text-display font-semibold tracking-wide tabular-nums text-brand-600">{record.ref}</p>
        <p className="mt-1 text-base text-ink">{record.name}</p>
        {record.preview ? <p className="mt-2 text-sm font-medium text-warning">ตัวอย่างเท่านั้น ยังไม่ได้บันทึกการสมัครจริง</p> : null}
      </div>

      <ul className="grid gap-2">
        {record.items.map((item) => {
          const dates = weeklyDates(item);
          return (
            <li className="rounded-lg border border-line bg-white px-4 py-3" key={item.roundId}>
              <p className="text-base font-semibold text-ink">{dates ? `ทุก${hh69WeekdayName(item.starts_at)}` : formatThaiDateLong(item.starts_at)}</p>
              <p className="text-h3 font-semibold tabular-nums text-ink">{hh69RoundTime(item)}</p>
              {dates ? (
                <p className="flex items-start gap-1.5 text-sm text-ink">
                  <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">{hh69SessionsText(dates)}</span>
                </p>
              ) : null}
              <p className="flex items-center gap-1.5 text-sm text-ink-muted">
                <UserCheck className="size-4 shrink-0" aria-hidden="true" />
                {item.coach}
              </p>
              {item.location ? (
                <p className="flex items-start gap-1.5 text-sm text-ink-muted">
                  <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {item.location}
                </p>
              ) : null}
              <p className="mt-2 text-base font-medium tabular-nums text-ink">
                ผู้สมัครลำดับที่ {item.queueNo} จาก {item.capacity}
              </p>
            </li>
          );
        })}
      </ul>

      <p className="text-center text-sm text-ink-muted">
        ยืนยันเมื่อ <span className="font-medium tabular-nums text-ink">{hh69FormatConfirmedAt(record.confirmedAt)}</span>
      </p>

      <p className="rounded-lg bg-warning-bg px-4 py-3 text-base text-warning">
        บันทึกภาพหน้าจอนี้ หรือจดเลขที่การจอง <span className="font-semibold">{record.ref}</span> ไว้ ใช้แจ้งชมรมเมื่อต้องการสอบถามหรือยกเลิก
      </p>

      <div className="grid gap-2 sm:grid-cols-2">
        <button
          className={buttonClass("primary", "lg")}
          onClick={async () => setCopied((await copyText(hh69DoneText(record, pageTitle))) ? "ok" : "failed")}
          type="button"
        >
          <Copy className="size-4" aria-hidden="true" />
          คัดลอกรายละเอียด
        </button>
        <button className={buttonClass("secondary", "lg")} onClick={onStartOver} type="button">
          สมัครให้ผู้อื่นเพิ่มเติม
        </button>
      </div>
      <p aria-live="polite" className={`-mt-2 min-h-6 text-center text-sm font-medium ${copied === "failed" ? "text-danger" : "text-success"}`}>
        {copied === "ok" ? "คัดลอกแล้ว วางในแชตหรือโน้ตได้เลย" : copied === "failed" ? "คัดลอกไม่สำเร็จ กรุณาบันทึกภาพหน้าจอแทน" : ""}
      </p>
    </div>
  );
}
