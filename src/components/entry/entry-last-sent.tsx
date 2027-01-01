"use client";

import Link from "next/link";

import { hh69ParseJson, useHh69Stored } from "@/components/hh69/public-storage";
import { buttonClass } from "@/components/ui/styles";
import { ENTRY_LAST_KEY } from "@/lib/entries/form-steps";

/** This browser has already sent an entry for this event: nobody should pay twice because they opened the shared link again. */
export function EntryLastSent({ eventId }: { eventId: string }) {
  const last = hh69ParseJson<{ event?: string; ref?: string }>(useHh69Stored(ENTRY_LAST_KEY));
  if (last?.event !== eventId || !last.ref) return null;
  return (
    <div className="mt-4 flex flex-col gap-2 rounded-lg border border-success/30 bg-success-bg px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm font-medium text-success">
        เครื่องนี้ส่งใบสมัครรายการนี้แล้ว เลขที่ <span className="font-semibold tabular-nums">{last.ref}</span>
      </p>
      <Link className={buttonClass("secondary")} href="/apply">
        ดูสถานะใบสมัคร
      </Link>
    </div>
  );
}
