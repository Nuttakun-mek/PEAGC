"use client";

import { CalendarDays, CheckCircle2, ImageDown, MapPin, UserCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateLong } from "@/lib/display";
import { type Hh69DoneImageInput, hh69PaintDoneImage } from "@/lib/hh69/done-image";
import { hh69FormatConfirmedAt, hh69RoundTime } from "@/lib/hh69/public";
import { hh69RoundEvery, hh69SessionsText } from "@/lib/hh69/series";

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
  /** Weekdays the group meets, 0 = Sunday (absent in records saved before groups had several days). */
  weekdays?: number[];
};

/** What step 5 shows, also kept in localStorage so a reload still shows the booking ref. */
export type Hh69DoneRecord = {
  cohortTitle: string;
  confirmedAt: string;
  items: Hh69DoneItem[];
  name: string;
  preview: boolean;
  ref: string;
  /** Booked on a test project (absent in records saved before test projects). */
  test?: boolean;
};

function weeklyDates(item: Hh69DoneItem) {
  return Array.isArray(item.sessions) && item.sessions.length ? item.sessions.map((date) => ({ date })) : null;
}

/** "ทุกวันจันทร์และวันพฤหัสบดี" for a class group ("จันทร์ 5 มกราคม 2570" for an old saved record). */
function itemDays(item: Hh69DoneItem) {
  return weeklyDates(item) ? hh69RoundEvery(item) : formatThaiDateLong(item.starts_at);
}

/** "ทุกวันจันทร์ 16:30–17:30 น.". */
function itemWhen(item: Hh69DoneItem) {
  return `${itemDays(item)} ${hh69RoundTime(item)}`;
}

export function hh69DoneText(record: Hh69DoneRecord, pageTitle: string) {
  return [
    pageTitle,
    record.cohortTitle,
    ...(record.test ? ["โครงการทดสอบ ไม่ใช่การสมัครเรียนจริง"] : []),
    `เลขที่การจอง ${record.ref}`,
    `ผู้สมัคร ${record.name}`,
    ...record.items.map((item, index) => {
      const dates = weeklyDates(item);
      return `กลุ่มที่ ${index + 1}: ${itemWhen(item)} · ${item.coach}${item.location ? ` · ${item.location}` : ""}${dates ? ` · ${hh69SessionsText(dates)}` : ""} · ผู้สมัครลำดับที่ ${item.queueNo} จาก ${item.capacity}`;
    }),
    `ยืนยันเมื่อ ${hh69FormatConfirmedAt(record.confirmedAt)}`,
  ].join("\n");
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** The booking picture as a PNG, drawn with the page's own font (Sarabun) once it is loaded. */
async function bookingPicture(input: Hh69DoneImageInput) {
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  if (document.fonts) {
    await Promise.all([400, 500, 600].map((weight) => document.fonts.load(`${weight} 32px ${family}`, "สมัครเรียน").catch(() => [])));
  }
  const crest = await loadImage("/brand/peagc-crest-256.png");
  const canvas = document.createElement("canvas");
  hh69PaintDoneImage(canvas, input, { crest, family });
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/png"));
}

function download(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type Saving = "idle" | "working" | "shown" | "failed";

/**
 * Step 5 เสร็จสิ้น: booking ref, each group with the queue number, confirmed time, and a button that
 * saves the booking as a picture. The picture is drawn as soon as the step shows, so the tap can
 * open the share sheet straight away (phones: save to photos or send in LINE); computers download
 * it. The picture also appears on the page, to press and hold where neither works (in-app browsers).
 */
export function Hh69Done({
  contactText,
  onStartOver,
  pageTitle,
  record,
}: {
  contactText: string;
  onStartOver: () => void;
  pageTitle: string;
  record: Hh69DoneRecord;
}) {
  const [saving, setSaving] = useState<Saving>("idle");
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const drawing = useRef<Promise<Blob> | null>(null);
  const fileName = `booking-${record.ref}.png`;

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    const job = bookingPicture({ contactText, pageTitle, record });
    drawing.current = job;
    job
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setPicture({ blob, url });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [contactText, pageTitle, record]);

  async function save() {
    setSaving("working");
    try {
      const blob = picture?.blob ?? (await (drawing.current ?? bookingPicture({ contactText, pageTitle, record })));
      const url = picture?.url ?? URL.createObjectURL(blob);
      if (!picture) setPicture({ blob, url });
      const file = new File([blob], fileName, { type: "image/png" });
      const phone = window.matchMedia?.("(pointer: coarse)").matches;
      if (phone && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `การจอง ${record.ref}` });
          setSaving("shown");
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            setSaving("idle");
            return;
          }
          // Share not allowed here: download instead.
        }
      }
      download(url, fileName);
      setSaving("shown");
    } catch {
      setSaving("failed");
    }
  }

  return (
    <div className="grid gap-5">
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden="true" />
        <p className="mt-2 text-h3 font-semibold text-success">สมัครสำเร็จ</p>
        <p className="mt-3 text-sm font-medium text-ink-muted">เลขที่การจอง</p>
        <p className="text-display font-semibold tracking-wide tabular-nums text-brand-600">{record.ref}</p>
        <p className="mt-1 text-base text-ink">{record.name}</p>
        {record.preview ? <p className="mt-2 text-sm font-medium text-warning">ตัวอย่างเท่านั้น ยังไม่ได้บันทึกการสมัครจริง</p> : null}
        {record.test ? <p className="mt-2 text-sm font-medium text-warning">โครงการทดสอบ ไม่ใช่การสมัครเรียนจริง</p> : null}
      </div>

      <ul className="grid gap-2">
        {record.items.map((item) => {
          const dates = weeklyDates(item);
          return (
            <li className="rounded-lg border border-line bg-white px-4 py-3" key={item.roundId}>
              <p className="text-base font-semibold text-ink">{itemDays(item)}</p>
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
        บันทึกรูปการจองนี้ หรือจดเลขที่การจอง <span className="font-semibold">{record.ref}</span> ไว้ ใช้แจ้งชมรมเมื่อต้องการสอบถามหรือยกเลิก
      </p>

      <div className="grid gap-2 sm:grid-cols-2">
        <button className={buttonClass("primary", "lg")} disabled={saving === "working"} onClick={save} type="button">
          <ImageDown className="size-4" aria-hidden="true" />
          {saving === "working" ? "กำลังสร้างรูป…" : "บันทึกรูปการจอง"}
        </button>
        <button className={buttonClass("secondary", "lg")} onClick={onStartOver} type="button">
          สมัครให้ผู้อื่นเพิ่มเติม
        </button>
      </div>
      <p aria-live="polite" className={`-mt-2 min-h-6 text-center text-sm font-medium ${saving === "failed" ? "text-danger" : "text-success"}`}>
        {saving === "shown"
          ? "ถ้ายังไม่พบรูปในเครื่อง กดค้าง (หรือคลิกขวา) ที่รูปด้านล่างแล้วเลือกบันทึกรูปภาพ"
          : saving === "failed"
            ? "สร้างรูปไม่สำเร็จ กรุณาบันทึกภาพหน้าจอแทน"
            : ""}
      </p>
      {saving === "shown" && picture ? (
        // A blob: URL drawn in this browser; next/image has nothing to optimise here.
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={hh69DoneText(record, pageTitle)} className="mx-auto w-full max-w-sm rounded-lg border border-line shadow-card" src={picture.url} />
      ) : null}
    </div>
  );
}
