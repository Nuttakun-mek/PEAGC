import { CalendarPlus, ListOrdered, UserPlus } from "lucide-react";
import Link from "next/link";

import { buttonClass } from "@/components/ui/styles";
import { hh69AdminHref } from "@/lib/hh69/admin";
import type { Hh69ScheduleStatus } from "@/lib/hh69/project-flow";
import type { WaitNotice } from "@/lib/hh69/waits";

/**
 * Projects whose learners are not in a class yet. Shown where staff would otherwise start adding
 * rounds by hand (the lesson calendar), which would leave the learners behind.
 */
export function Hh69ScheduleNotice({ rows }: { rows: Hh69ScheduleStatus[] }) {
  const waiting = rows.filter((row) => row.unseated > 0);
  if (!waiting.length) return null;
  return (
    <section aria-label="โครงการที่ยังไม่จัดตาราง" className="rounded-xl border border-warning/30 bg-warning-bg px-4 py-3">
      <ul className="grid gap-3">
        {waiting.map((row) => (
          <li className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" key={row.cohort_id}>
            <p className="text-sm text-ink">
              <span className="font-semibold">{row.title}</span> มีผู้เรียน {row.unseated} คนที่ยังไม่มีคาบเรียน
              <span className="block text-ink-muted">จัดตารางจากใบสมัครได้เลย ไม่ต้องสร้างรอบหรือพิมพ์ชื่อเอง</span>
            </p>
            <Link className={`${buttonClass("primary", "sm")} shrink-0`} href={hh69AdminHref({ cohort: row.cohort_id, hash: "sessions", tab: "sessions" })}>
              <CalendarPlus aria-hidden="true" className="size-4" />
              ไปจัดตาราง
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Free places with people waiting that the system does not hand out by itself. */
export function Hh69WaitNotice({ rows }: { rows: WaitNotice[] }) {
  if (!rows.length) return null;
  return (
    <section aria-label="ที่ว่างรอเจ้าหน้าที่จัด" className="rounded-xl border border-warning/30 bg-warning-bg px-4 py-3">
      <ul className="grid gap-3">
        {rows.map((row) => (
          <li className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" key={row.cohortId}>
            <p className="text-sm text-ink">
              <span className="font-semibold">{row.title}</span> มีที่ว่างรอเจ้าหน้าที่จัด {[row.classes ? `${row.classes} คาบ` : "", row.groups ? `${row.groups} กลุ่ม` : ""].filter(Boolean).join(" และ ")}
              <span className="block text-ink-muted">มีคนรอคิวอยู่ แต่ระบบไม่จัดให้เอง</span>
            </p>
            <Link className={`${buttonClass("primary", "sm")} shrink-0`} href={hh69AdminHref({ cohort: row.cohortId, hash: "waits", tab: "waits" })}>
              <ListOrdered aria-hidden="true" className="size-4" />
              ไปจัดคิว
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Members page: learners of running projects who have not signed up as members yet. */
export function Hh69NoMemberNotice({ rows }: { rows: Hh69ScheduleStatus[] }) {
  const waiting = rows.filter((row) => row.without_member > 0);
  if (!waiting.length) return null;
  return (
    <section aria-label="ผู้เรียนที่ยังไม่สมัครสมาชิก" className="mt-6 rounded-xl border border-info/25 bg-white px-5 py-4 shadow-card">
      <ul className="grid gap-3">
        {waiting.map((row) => (
          <li className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" key={row.cohort_id}>
            <p className="text-sm text-ink">
              <span className="font-semibold">{row.title}</span> มีผู้เรียน {row.without_member} จาก {row.learners} คนที่ยังไม่สมัครสมาชิก
              <span className="block text-ink-muted">เมื่อสมัครด้วยรหัสพนักงานเดิม ใบสมัครเรียนจะขึ้นให้ตรวจพร้อมกัน</span>
            </p>
            <Link className={`${buttonClass("secondary", "sm")} shrink-0`} href={hh69AdminHref({ cohort: row.cohort_id, noMember: true, tab: "bookings" })}>
              <UserPlus aria-hidden="true" className="size-4" />
              ดูรายชื่อและชวนสมัคร
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
