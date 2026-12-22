
import Link from "next/link";

import {
  archiveLessonCoach,
  archiveLessonVenue,
  saveLessonCoach,
  saveLessonVenue,
} from "@/app/admin/lessons/catalog-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { CreateDrawer } from "@/components/create-drawer";
import { EditRow } from "@/components/edit-row";
import { LessonsAdminCoachCodes } from "@/components/lessons-admin-coach-codes";
import { Required, UnitInput, cardFlat, sectionTitle } from "@/components/lessons-admin-fields";
import { LessonsCoachCodeFields } from "@/components/lessons-coach-code-fields";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, buttonDanger, buttonPrimary, fieldInput, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { formatPhone, orUnset, phoneHref } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { formatHours } from "@/lib/lessons/admin";
import type { CoachCodeBook, CoachCodeRow } from "@/lib/lessons/coach-code";
import { lessonCoachStatusLabels, lessonVenueStatusLabels } from "@/lib/lessons/labels";
import type { LessonCoach, LessonVenue } from "@/lib/lessons/types";

// แท็บ "ผู้สอนและสถานที่": the members who teach (type "ผู้สอน" in รายชื่อสมาชิก) with their
// teaching name, number and hours this month, and venues with bays and seats per bay.

type CoachesProps = {
  bypass: boolean;
  /** instructor codes; null before the migration: nothing about codes is shown */
  codeBook: CoachCodeBook | null;
  coaches: LessonCoach[];
  /** the status shown on the page is an error (keeps a submitted add panel or edit row open) */
  failed: boolean;
  hours: Map<string, { hours: number; rounds: number }>;
  monthLabel: string;
  v2: boolean;
  venues: LessonVenue[];
  /** changes on every server render (see CreateDrawer, EditRow) */
  version: number;
};

function CoachForm({ code, codeBook, coach, disabled }: { code?: CoachCodeRow; codeBook: CoachCodeBook | null; coach: LessonCoach; disabled: boolean }) {
  const SaveIcon = appIcons.save;
  return (
    <form action={saveLessonCoach} className="@container grid gap-4">
      <input name="coachId" type="hidden" value={coach.id} />
      <div className="grid gap-4 @md:grid-cols-[minmax(0,1fr)_9rem_10rem]">
        {coach.member_id ? null : (
          <label className="block">
            <span className={fieldLabel}>ชื่อ-นามสกุล<Required /></span>
            <input className={fieldInput} defaultValue={coach.full_name} disabled={disabled} name="fullName" required />
          </label>
        )}
        <label className="block">
          <span className={fieldLabel}>ชื่อที่ใช้สอน</span>
          <input className={fieldInput} defaultValue={coach.nickname ?? ""} disabled={disabled} name="nickname" placeholder="เช่น โปรต้น" />
        </label>
        {coach.member_id ? null : (
          <label className="block">
            <span className={fieldLabel}>เบอร์โทร</span>
            <input className={fieldInput} defaultValue={coach.phone ?? ""} disabled={disabled} inputMode="tel" name="phone" placeholder="08x-xxx-xxxx" type="tel" />
          </label>
        )}
      </div>
      {codeBook && !coach.member_id ? (
        <LessonsCoachCodeFields
          book={codeBook}
          coachId={coach.id}
          disabled={disabled}
          key={`${code?.type_id}-${code?.code_no}`}
          saved={{ no: code?.code_no ?? null, typeId: code?.type_id ?? null }}
        />
      ) : null}
      <MoreSettings hint="สถานะ ประวัติย่อ">
        <label className="block">
          <span className={fieldLabel}>สถานะ</span>
          <select className={`${fieldInput} sm:max-w-48`} defaultValue={coach.status} disabled={disabled} name="status">
            <option value="active">สอนอยู่</option>
            <option value="inactive">พักการสอน</option>
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>ประวัติย่อ</span>
          <textarea className={fieldTextarea} defaultValue={coach.bio ?? ""} disabled={disabled} name="bio" placeholder="ประสบการณ์ ความถนัด (สมาชิกเห็นข้อความนี้)" rows={2} />
        </label>
      </MoreSettings>
      <button className={`${buttonPrimary} w-full @md:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        บันทึกการแก้ไข
      </button>
    </form>
  );
}

function VenueForm({ disabled, venue }: { disabled: boolean; venue?: LessonVenue }) {
  const SaveIcon = appIcons.save;
  return (
    <form action={saveLessonVenue} className="@container grid gap-4">
      {venue ? <input name="venueId" type="hidden" value={venue.id} /> : null}
      <label className="block">
        <span className={fieldLabel}>ชื่อสถานที่<Required /></span>
        <input className={fieldInput} defaultValue={venue?.name ?? ""} disabled={disabled} name="name" placeholder="เช่น สนามไดร์ฟ กฟภ." required />
      </label>
      <div className="grid max-w-md grid-cols-2 gap-4">
        <UnitInput defaultValue={venue?.bay_count ?? 1} disabled={disabled} hint="1 = ใช้ทั้งสถานที่" label={<>จำนวนช่องซ้อม<Required /></>} max="500" min="1" name="bayCount" required unit="ช่อง" />
        <UnitInput defaultValue={venue?.capacity_per_bay ?? 1} disabled={disabled} label={<>รับได้ต่อช่อง<Required /></>} max="100" min="1" name="capacityPerBay" required unit="คน" />
      </div>
      <MoreSettings hint="จุดนัดพบ หมายเหตุ สถานะ">
        <label className="block">
          <span className={fieldLabel}>ที่อยู่ / จุดนัดพบ</span>
          <input className={fieldInput} defaultValue={venue?.address ?? ""} disabled={disabled} name="address" />
        </label>
        <label className="block">
          <span className={fieldLabel}>หมายเหตุ (สมาชิกเห็น)</span>
          <input className={fieldInput} defaultValue={venue?.note ?? ""} disabled={disabled} name="note" placeholder="เช่น ปิดวันจันทร์" />
        </label>
        <label className="block">
          <span className={fieldLabel}>สถานะ</span>
          <select className={`${fieldInput} sm:max-w-48`} defaultValue={venue?.status ?? "active"} disabled={disabled} name="status">
            <option value="active">ใช้งาน</option>
            <option value="inactive">ปิดใช้งาน</option>
          </select>
        </label>
      </MoreSettings>
      <button className={`${buttonPrimary} w-full @md:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        {venue ? "บันทึกการแก้ไข" : "บันทึกสถานที่"}
      </button>
    </form>
  );
}

export function LessonsAdminCoaches(props: CoachesProps) {
  const EditIcon = appIcons.edit;
  const DeleteIcon = appIcons.delete;
  const CheckInIcon = appIcons.checkIn;
  const CoachIcon = appIcons.coach;
  if (!props.v2) {
    return (
      <section className={`mt-6 p-5 ${cardFlat}`}>
        <h2 className={sectionTitle}>ผู้สอนและสถานที่</h2>
        <p className="mt-1 text-sm text-ink-muted">ใช้ได้หลังอัปเดตฐานข้อมูล (lessons v2) ตอนนี้ยังพิมพ์ชื่อผู้สอนและสถานที่ในแต่ละรอบได้ตามเดิม</p>
      </section>
    );
  }

  const codes = new Map(props.codeBook?.rows.map((row) => [row.coach_id, row]));

  return (
    <>
      <section className={`mt-6 scroll-mt-24 ${cardFlat}`} id="coaches">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className={sectionTitle}>ผู้สอน {props.coaches.length} คน</h2>
            <p className="mt-1 text-sm text-ink-muted">ชั่วโมงสอน{props.monthLabel}</p>
          </div>
          <Link className={`${buttonClass("secondary")} w-fit shrink-0`} href={`/admin/members${props.bypass ? "?bypass=admin" : ""}`}>
            <CoachIcon className="size-4" aria-hidden="true" />
            ไปที่รายชื่อสมาชิก
          </Link>
        </div>
        <p className="border-b border-line px-5 py-3 text-sm text-ink-muted">
          เพิ่มหรือนำผู้สอนออก และแก้เลขผู้สอน ที่ รายชื่อสมาชิก &gt; แก้ไข &gt; ประเภทสมาชิก หน้านี้แก้ได้เฉพาะชื่อที่ใช้สอน สถานะ และประวัติย่อ
        </p>
        {props.coaches.length ? (
          <div className="divide-y divide-line">
            {props.coaches.map((coach) => {
              const hours = props.hours.get(coach.id) ?? { hours: 0, rounds: 0 };
              const phone = phoneHref(coach.phone);
              const code = codes.get(coach.id);
              return (
                <EditRow
                  failed={props.failed}
                  id={`coach-${coach.id}`}
                  key={coach.id}
                  summary={
                    <>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-ink">
                            {coach.full_name}
                            {coach.nickname ? <span className="font-normal text-ink-muted"> ({coach.nickname})</span> : null}
                          </p>
                          {code ? (
                            <StatusBadge className="tabular-nums" tone="info">
                              <span className="sr-only">รหัสผู้สอน </span>
                              {code.code}
                            </StatusBadge>
                          ) : null}
                          <StatusBadge tone={coach.status === "active" ? "success" : "neutral"}>{lessonCoachStatusLabels[coach.status] ?? coach.status}</StatusBadge>
                        </div>
                        {coach.member_id || coach.user_id ? null : <p className="mt-0.5 text-sm text-ink-muted">ไม่ได้เป็นสมาชิก จึงไม่มีหน้าผู้สอน</p>}
                      </div>
                      <p className="text-sm text-ink">
                        <span className="text-ink-subtle md:hidden">โทร </span>
                        {coach.phone ? phone ? <a className="text-brand-600 underline-offset-4 hover:underline" href={phone}>{formatPhone(coach.phone)}</a> : formatPhone(coach.phone) : orUnset(null)}
                      </p>
                      <p className="text-sm tabular-nums text-ink">
                        <span className="text-ink-subtle md:hidden">เดือนนี้ </span>
                        {formatHours(hours.hours)}
                        {hours.rounds ? <span className="text-ink-muted"> ({hours.rounds} รอบ)</span> : null}
                      </p>
                      <span className={`${buttonClass("secondary", "sm")} w-fit`}>
                        <EditIcon className="size-4" aria-hidden="true" />
                        แก้ไข
                      </span>
                    </>
                  }
                  summaryClassName="grid cursor-pointer list-none gap-2 px-5 py-4 transition hover:bg-canvas md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_6.5rem] md:items-center md:gap-4"
                  version={props.version}
                >
                  <div className="grid gap-3 border-t border-line bg-canvas/60 px-5 py-4">
                    <div className="rounded-lg border border-line bg-white p-4">
                      <CoachForm code={code} codeBook={props.codeBook} coach={coach} disabled={props.bypass} />
                    </div>
                    {coach.member_id ? (
                      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4 text-sm text-ink-muted">
                        <p className="min-w-0 flex-1">ชื่อ เบอร์โทร เลขผู้สอน และการเลิกเป็นผู้สอน แก้ที่ข้อมูลสมาชิก</p>
                        <Link className={buttonClass("secondary", "sm")} href={`/admin/members?member=${coach.member_id}#member-${coach.member_id}`}>
                          เปิดข้อมูลสมาชิก
                        </Link>
                      </div>
                    ) : props.bypass ? null : (
                      <form action={archiveLessonCoach} className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/20 bg-white p-4">
                        <input name="coachId" type="hidden" value={coach.id} />
                        <p className="min-w-0 flex-1 text-sm text-ink-muted">เก็บถาวร = ไม่แสดงในรายชื่อแล้ว รอบเรียนเดิมยังแสดงชื่อผู้สอนคนนี้</p>
                        <ConfirmSubmitButton className={buttonDanger} confirmLabel="เก็บถาวร" message={`เก็บผู้สอน "${coach.full_name}" ถาวร?`}>
                          <DeleteIcon className="size-4" aria-hidden="true" />
                          เก็บถาวร
                        </ConfirmSubmitButton>
                      </form>
                    )}
                  </div>
                </EditRow>
              );
            })}
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-ink-muted">ยังไม่มีผู้สอน เปลี่ยนประเภทสมาชิกเป็น &quot;ผู้สอน&quot; แล้วชื่อจะขึ้นที่นี่</p>
        )}
      </section>

      {props.codeBook ? <LessonsAdminCoachCodes book={props.codeBook} disabled={props.bypass} listedCoachIds={props.coaches.map((coach) => coach.id)} /> : null}

      <section className={`mt-6 scroll-mt-24 ${cardFlat}`} id="venues">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className={sectionTitle}>สถานที่ {props.venues.length} แห่ง</h2>
          <CreateDrawer failed={props.failed} hint="ชื่อ จำนวนช่องซ้อม คนต่อช่อง" label="เพิ่มสถานที่" title="เพิ่มสถานที่" version={props.version}>
            <VenueForm disabled={props.bypass} />
          </CreateDrawer>
        </div>
        {props.venues.length ? (
          <div className="divide-y divide-line">
            {props.venues.map((venue) => (
              <EditRow
                failed={props.failed}
                id={`venue-${venue.id}`}
                key={venue.id}
                summary={
                  <>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-ink">{venue.name}</p>
                        <StatusBadge tone={venue.status === "active" ? "success" : "neutral"}>{lessonVenueStatusLabels[venue.status] ?? venue.status}</StatusBadge>
                      </div>
                      <p className="mt-0.5 text-sm text-ink-muted">{[venue.address, venue.note].filter(Boolean).join(" · ") || "ไม่มีหมายเหตุ"}</p>
                    </div>
                    <p className="text-sm tabular-nums text-ink">
                      {venue.bay_count > 1 ? `${venue.bay_count} ช่อง × ${venue.capacity_per_bay} คน = ${venue.bay_count * venue.capacity_per_bay} คน` : `รับได้ ${venue.capacity_per_bay} คน`}
                    </p>
                    <span className={`${buttonClass("secondary", "sm")} w-fit`}>
                      <EditIcon className="size-4" aria-hidden="true" />
                      แก้ไข
                    </span>
                  </>
                }
                summaryClassName="grid cursor-pointer list-none gap-2 px-5 py-4 transition hover:bg-canvas md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_6.5rem] md:items-center md:gap-4"
                version={props.version}
              >
                <div className="grid gap-3 border-t border-line bg-canvas/60 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4">
                    <p className="min-w-0 flex-1 text-sm text-ink-muted">
                      QR เช็กชื่อประจำสถานที่ พิมพ์ติดไว้ที่จุดลงทะเบียนครั้งเดียว ผู้เรียนสแกนแล้วเช็กชื่อรอบที่จองไว้ที่นี่ได้ทุกรอบ
                    </p>
                    <Link className={buttonClass("secondary", "sm")} href={`/admin/lessons/venues/${venue.id}/qr${props.bypass ? "?bypass=admin" : ""}`}>
                      <CheckInIcon className="size-4" aria-hidden="true" />
                      QR เช็กชื่อ
                    </Link>
                  </div>
                  <div className="rounded-lg border border-line bg-white p-4">
                    <VenueForm disabled={props.bypass} venue={venue} />
                  </div>
                  {props.bypass ? null : (
                    <form action={archiveLessonVenue} className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/20 bg-white p-4">
                      <input name="venueId" type="hidden" value={venue.id} />
                      <p className="min-w-0 flex-1 text-sm text-ink-muted">เก็บถาวร = เลือกสถานที่นี้ตอนสร้างรอบไม่ได้แล้ว รอบเดิมยังแสดงชื่อสถานที่</p>
                      <ConfirmSubmitButton className={buttonDanger} confirmLabel="เก็บถาวร" message={`เก็บสถานที่ "${venue.name}" ถาวร?`}>
                        <DeleteIcon className="size-4" aria-hidden="true" />
                        เก็บถาวร
                      </ConfirmSubmitButton>
                    </form>
                  )}
                </div>
              </EditRow>
            ))}
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-sm text-ink-muted">ยังไม่มีสถานที่ กด &quot;เพิ่มสถานที่&quot; ด้านบน ระบุจำนวนช่องซ้อมเพื่อให้เตือนเมื่อจองช่องซ้ำ</p>
        )}
      </section>
    </>
  );
}
