import { Link2, RefreshCw, Search, Unlink } from "lucide-react";

import { linkApplicant, rematchApplicants, unlinkApplicant } from "@/app/admin/members/applicant-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { ApplicantCheckChips } from "@/components/lesson-applicant-queue";
import { LessonEntitlementHistory } from "@/components/lesson-entitlement-history";
import { StatusBanner, toneForStatus } from "@/components/status-banner";
import { buttonClass, card, fieldInputClass } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import {
  type ApplicantLink,
  type ApplicantSearchRow,
  type EntitlementEvent,
  linkMethodLabels,
  loadEntitlementEvents,
  loadMemberApplicantLinks,
  maskPhone,
  searchApplicants,
} from "@/lib/lessons/applicant-links";
import { createClient } from "@/lib/supabase/server";

const statusMessages: Record<string, string> = {
  "applicant-already-linked": "ใบสมัครเรียนนี้ผูกกับสมาชิกคนอื่นแล้ว ต้องยกเลิกการผูกเดิมก่อน",
  "applicant-failed": "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  "applicant-linked": "ผูกใบสมัครเรียนกับสมาชิกแล้ว และบันทึกลงประวัติสิทธิ์การเรียน",
  "applicant-not-open": "รายการนี้ถูกดำเนินการไปแล้ว",
  "applicant-unlinked": "ยกเลิกการผูกแล้ว ประวัติสิทธิ์ยังเก็บไว้ครบ",
  "db-outdated": "ฐานข้อมูลยังไม่ได้อัปเดต (migration 20261219100000)",
};

const successStatuses = new Set(["applicant-linked", "applicant-unlinked", "applicant-rematched"]);

const sampleLinks: ApplicantLink[] = [
  {
    applicant: { booked_at: "2026-12-01T03:00:00Z", cohort_title: "โครงการกอล์ฟคนละครึ่ง รุ่น 1", emp_id: "497901", first_name: "สมชาย", last_name: "ใจดี", phone: "0812345678", session_count: 10 },
    checks: { association_no: false, employee_code: true, name: true, phone: true },
    created_at: "2026-12-18T03:00:00Z",
    decided_at: "2026-12-18T03:00:00Z",
    id: "sample-link",
    member_id: "sample",
    method: "auto",
    note: null,
    status: "linked",
  },
];

const sampleEvents: EntitlementEvent[] = [
  { delta_sessions: 10, event_type: "granted", id: 1, member_code: "PEAGC-0100", occurred_at: "2026-12-01T03:00:00Z", reason: "สิทธิ์เรียนจากการสมัคร โครงการกอล์ฟคนละครึ่ง รุ่น 1", source: "hh69", source_ref: "โครงการกอล์ฟคนละครึ่ง รุ่น 1" },
  { delta_sessions: 0, event_type: "linked_member", id: 2, member_code: "PEAGC-0100", occurred_at: "2026-12-18T03:00:00Z", reason: "จับคู่อัตโนมัติ: รหัสพนักงาน เบอร์โทร และชื่อ-นามสกุลตรงกัน", source: "hh69", source_ref: "โครงการกอล์ฟคนละครึ่ง รุ่น 1" },
];

/**
 * Admin member detail: lesson applications made before this person was a member, linked to the
 * member number (automatically, by staff confirmation or by hand), plus the entitlement history.
 */
export async function LessonApplicantMemberPanel({
  clubId,
  isBypass,
  memberId,
  query,
}: {
  clubId: string | null;
  isBypass: boolean;
  memberId: string;
  query: { applicant?: string; linked?: string; status?: string; suggested?: string };
}) {
  const search = (query.applicant ?? "").trim().slice(0, 60);
  let available = true;
  let links: ApplicantLink[] = sampleLinks;
  let events: EntitlementEvent[] = sampleEvents;
  let results: ApplicantSearchRow[] = [];

  if (!isBypass && clubId) {
    const supabase = await createClient();
    const [linkResult, eventResult, searchResult] = await Promise.all([
      loadMemberApplicantLinks(supabase, memberId),
      loadEntitlementEvents(supabase, memberId),
      search.length >= 2 ? searchApplicants(clubId, search) : Promise.resolve({ available: true, rows: [] as ApplicantSearchRow[] }),
    ]);
    available = linkResult.available && eventResult.available && searchResult.available;
    links = linkResult.rows;
    events = eventResult.rows;
    results = searchResult.rows;
  }

  let message = query.status ? statusMessages[query.status] : undefined;
  if (query.status === "applicant-rematched") {
    message = `ตรวจจับคู่แล้ว: ผูกอัตโนมัติ ${query.linked ?? 0} รายการ · รอเจ้าหน้าที่ยืนยัน ${query.suggested ?? 0} รายการ`;
  }

  return (
    <section aria-labelledby="lesson-applications-title" className={`${card} scroll-mt-24`} id="lesson-applications">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="lesson-applications-title">
          <Link2 className="size-5 text-brand-600" aria-hidden="true" />
          การสมัครเรียนก่อนเป็นสมาชิก
        </h2>
        <form action={rematchApplicants}>
          <input name="memberId" type="hidden" value={memberId} />
          <button className={buttonClass("secondary", "sm")} disabled={isBypass || !available} type="submit">
            <RefreshCw className="size-4" aria-hidden="true" />
            ตรวจจับคู่อีกครั้ง
          </button>
        </form>
      </div>
      <p className="mt-1 text-sm text-ink-muted">
        ระบบจับคู่อัตโนมัติเมื่ออนุมัติสมาชิก หากรหัสพนักงาน เบอร์โทร และชื่อ-นามสกุลตรงกันทั้งหมด หากตรงบางส่วนจะเข้าคิวรอเจ้าหน้าที่ยืนยันในหน้ารายชื่อสมาชิก
      </p>

      {message ? (
        <StatusBanner className="mt-3" tone={successStatuses.has(query.status ?? "") ? "success" : toneForStatus(query.status)}>
          {message}
        </StatusBanner>
      ) : null}
      {available ? null : (
        <p className="mt-3 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning">
          ฐานข้อมูลยังไม่ได้อัปเดต (migration 20261219100000) จึงยังจับคู่ผู้สมัครเรียนไม่ได้
        </p>
      )}

      <h3 className="mt-4 text-sm font-semibold text-ink">ใบสมัครเรียนที่ผูกแล้ว</h3>
      {links.length ? (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {links.map((link) => (
            <li className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" key={link.id}>
              <div className="min-w-0">
                <p className="font-semibold text-ink">{link.applicant.cohort_title ?? "การสมัครเรียน"}</p>
                <p className="text-ink-muted">
                  {[link.applicant.first_name, link.applicant.last_name].filter(Boolean).join(" ")} · รหัสพนักงาน {link.applicant.emp_id ?? "-"} ·{" "}
                  {maskPhone(link.applicant.phone)} · {link.applicant.session_count ?? "-"} คาบ
                </p>
                <p className="text-xs text-ink-subtle">
                  {linkMethodLabels[link.method] ?? link.method} เมื่อ {formatThaiDateShort(link.decided_at ?? link.created_at)}
                </p>
                <div className="mt-1.5">
                  <ApplicantCheckChips checks={link.checks} />
                </div>
              </div>
              <form action={unlinkApplicant}>
                <input name="memberId" type="hidden" value={memberId} />
                <input name="linkId" type="hidden" value={link.id} />
                <ConfirmSubmitButton
                  className={buttonClass("ghost", "sm")}
                  confirmLabel="ยกเลิกการผูก"
                  disabled={isBypass}
                  message="ยกเลิกการผูกใบสมัครเรียนนี้กับสมาชิก ประวัติสิทธิ์การเรียนจะบันทึกการยกเลิกนี้ไว้ด้วย และสามารถผูกใหม่ได้ภายหลัง"
                  title="ยกเลิกการผูกใบสมัครเรียน"
                >
                  <Unlink className="size-4" aria-hidden="true" />
                  ยกเลิกการผูก
                </ConfirmSubmitButton>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-ink-muted">ยังไม่มีใบสมัครเรียนที่ผูกกับสมาชิกนี้</p>
      )}

      <h3 className="mt-5 text-sm font-semibold text-ink">ค้นหาใบสมัครเรียนเพื่อผูกด้วยตนเอง</h3>
      <form className="mt-2 flex flex-wrap gap-2" method="get">
        <input
          aria-label="ค้นหาด้วยชื่อ รหัสพนักงาน หรือเบอร์โทร"
          className={`${fieldInputClass("sm", { margin: false })} min-w-0 flex-1`}
          defaultValue={search}
          disabled={!available}
          minLength={2}
          name="applicant"
          placeholder="ชื่อ รหัสพนักงาน หรือเบอร์โทร"
        />
        {isBypass ? <input name="bypass" type="hidden" value="admin" /> : null}
        <button className={buttonClass("secondary", "sm")} disabled={!available} type="submit">
          <Search className="size-4" aria-hidden="true" />
          ค้นหา
        </button>
      </form>
      {search.length >= 2 ? (
        results.length ? (
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {results.map((row) => (
              <li className="grid gap-2 px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" key={row.booking_id}>
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {row.first_name} {row.last_name}
                    {row.nickname ? <span className="font-normal text-ink-muted"> ({row.nickname})</span> : null}
                  </p>
                  <p className="tabular-nums text-ink-muted">
                    {row.cohort_title} · รหัสพนักงาน {row.emp_id} · {maskPhone(row.phone)} · สมัครเมื่อ {formatThaiDateShort(row.booked_at)}
                  </p>
                </div>
                {row.linked_member_id === memberId ? (
                  <span className="text-sm font-medium text-success">ผูกกับสมาชิกนี้แล้ว</span>
                ) : row.linked_member_id ? (
                  <span className="text-sm text-ink-subtle">ผูกกับสมาชิกคนอื่นแล้ว</span>
                ) : (
                  <form action={linkApplicant}>
                    <input name="memberId" type="hidden" value={memberId} />
                    <input name="bookingId" type="hidden" value={row.booking_id} />
                    <button className={buttonClass("primary", "sm")} disabled={isBypass} type="submit">
                      <Link2 className="size-4" aria-hidden="true" />
                      ผูกกับสมาชิกนี้
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-muted">ไม่พบใบสมัครเรียนที่ตรงกับ “{search}”</p>
        )
      ) : null}

      <h3 className="mt-5 text-sm font-semibold text-ink">ประวัติสิทธิ์การเรียน</h3>
      <div className="mt-2">
        <LessonEntitlementHistory events={events} />
      </div>
    </section>
  );
}
