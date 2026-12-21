"use client";

import { ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { SlotForm, type SlotFormProps } from "@/components/lessons-admin-slot-form";
import { hh69DateReadout } from "@/lib/hh69/when";

/**
 * Wraps the lesson calendar: a tap on an empty cell (any element with data-add-slot="2026-12-22"
 * or "2026-12-22T17:00") opens the round form in the side panel with that day and time filled in.
 * The saved round shows up on the same calendar.
 */
export function LessonsAdminQuickAdd({
  children,
  projectHref,
  version,
  ...form
}: Omit<SlotFormProps, "defaults" | "slot"> & { children: React.ReactNode; /** the class form of sign-up projects; null when there are none */ projectHref: string | null; version: number }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [cell, setCell] = useState<{ date: string; key: number; start?: string } | null>(null);

  // The first server render after a submit means the round was saved. Other renders are the
  // calendar refreshing itself, which must not close a form someone is filling in.
  const submitted = useRef(false);
  useEffect(() => {
    if (!submitted.current) return;
    submitted.current = false;
    dialogRef.current?.close();
  }, [version]);

  const onClick = (event: React.MouseEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-add-slot]");
    if (!target) return;
    const [date = "", start] = (target.dataset.addSlot ?? "").split("T");
    setCell({ date, key: event.timeStamp, start });
    dialogRef.current?.showModal();
  };

  return (
    <>
      <div className="contents" onClick={onClick}>
        {children}
      </div>
      <dialog
        aria-label="เพิ่มรอบเรียน"
        className="side-drawer"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        onSubmit={() => {
          submitted.current = true;
        }}
        ref={dialogRef}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-h3 font-semibold text-ink">เพิ่มรอบเรียน</p>
            {cell ? <p className="mt-0.5 text-sm text-ink-muted">{hh69DateReadout(cell.date)}</p> : null}
          </div>
          <button
            aria-label="ปิด"
            className="-m-1 flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink"
            onClick={() => dialogRef.current?.close()}
            type="button"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {cell && projectHref ? (
            <Link
              className="mb-5 flex min-h-11 items-center justify-between gap-3 rounded-lg bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-600 hover:underline"
              href={`${projectHref}&date=${cell.date}${cell.start ? `&time=${encodeURIComponent(cell.start)}` : ""}`}
            >
              สร้างคาบให้ผู้เรียนของโครงการแทน
              <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          ) : null}
          {cell ? <SlotForm {...form} defaults={cell} key={cell.key} /> : null}
        </div>
      </dialog>
    </>
  );
}
