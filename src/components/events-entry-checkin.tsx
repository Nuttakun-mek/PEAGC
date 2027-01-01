"use client";

import { CheckCircle2, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useState } from "react";

import { type AttendanceAction, type DeskAnswer, setDivision, updateAttendance } from "@/app/admin/events/[eventId]/actions";
import { useDeskAction } from "@/components/events-entry-action";
import { EventsEntryFinder } from "@/components/events-entry-finder";
import { EventsEntryPress } from "@/components/events-entry-press";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { formatPhone, phoneHref } from "@/lib/display";
import type { EntryPaymentState } from "@/lib/entries/state";
import { holdsSeat, isPairable, registrationStatusLabels } from "@/lib/events/pairing";
import { moneyWords, personMatches, refundWarning } from "@/lib/events/workflow-entries";
import { appIcons } from "@/lib/icons";

export type CheckinPerson = {
  /** Clock time, "06:45 น." */
  checkedInAt: string | null;
  /** Member number, or the employee code typed on the form. */
  code: string | null;
  division: string | null;
  /** Has an entry of the form, so there is one to open. */
  entry: boolean;
  /** "ก๊วน 3 · 07:16 น. · หลุม 1" */
  group: string | null;
  handicap: string | null;
  id: string;
  memberId: string | null;
  name: string;
  /** Money, or a slip that can be read, is still missing. */
  owes: boolean;
  payment: EntryPaymentState | null;
  phone: string | null;
  promoted: boolean;
  /** Place in the waiting list. */
  queue: number | null;
  ref: string | null;
  status: string;
  /** Own tee, when it is not the event's. */
  tee: string | null;
};

const views: { key: string; label: string; shows: (person: CheckinPerson) => boolean }[] = [
  { key: "seated", label: "ผู้เล่น", shows: (person) => holdsSeat(person.status) },
  { key: "unchecked", label: "ยังไม่เช็กอิน", shows: (person) => isPairable(person.status) && !person.checkedInAt },
  { key: "unpaid", label: "ค้างชำระ", shows: (person) => person.owes },
  { key: "waitlist", label: "คิวสำรอง", shows: (person) => person.status === "waitlist" },
  { key: "all", label: "ทั้งหมด", shows: () => true },
];

/** What the list shows while the answer is on its way. */
const expected: Record<AttendanceAction, Partial<CheckinPerson>> = {
  cancel: { group: null, owes: false, status: "cancelled" },
  check_in: { checkedInAt: "เมื่อสักครู่" },
  no_show: { checkedInAt: null, group: null, owes: false, status: "no_show" },
  seat: {},
  undo_check_in: { checkedInAt: null },
  undo_no_show: {},
};

/** Statuses worth a badge at the desk; "confirmed" and "paid" are what everybody should be. */
const plain = ["registered", "paid", "checked_in"];

/**
 * Participants and check-in: type a few letters, press one big button. Nothing leaves the page, so
 * the search and the opened row stay; the rest of the page follows with the numbers.
 */
export function EventsEntryCheckin({
  canRun,
  divisions,
  eventId,
  exportPath,
  fee,
  form,
  people,
  startView,
  today,
}: {
  canRun: boolean;
  divisions: string[];
  eventId: string;
  exportPath: string;
  fee: number;
  /** the event takes entries on the form, so there is an entries page */
  form: boolean;
  people: CheckinPerson[];
  startView: string | undefined;
  /** it is the day of the event */
  today: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [viewKey, setViewKey] = useState(startView);
  const [openId, setOpenId] = useState<string | null>(null);
  const { banner, run } = useDeskAction();
  const [shown, expect] = useOptimistic(people, (current, change: Partial<CheckinPerson> & { id: string }) =>
    current.map((person) => (person.id === change.id ? { ...person, ...change } : person)),
  );

  const view = views.find((item) => item.key === viewKey) ?? views[0];
  // Somebody is searched among everybody, also when they are in the queue or have cancelled.
  const listed = typed.trim() ? shown.filter((person) => personMatches(typed, [person.name, person.code, person.ref, person.phone])) : shown.filter(view.shows);

  /** Several people can be on their way at once, so every answer says who it is about. */
  function send(person: CheckinPerson, change: Partial<CheckinPerson>, action: () => Promise<DeskAnswer>) {
    run(
      async () => {
        const { message, ok } = await action();
        return { message: `${person.name}: ${message}`, ok };
      },
      { meanwhile: () => expect({ id: person.id, ...change }) },
    );
  }
  const queued = shown.some((person) => person.status === "waitlist");
  const attend = (person: CheckinPerson, action: AttendanceAction) => send(person, expected[action], () => updateAttendance({ action, eventId, registrationId: person.id }));

  const DownloadIcon = appIcons.download;
  const CheckInIcon = appIcons.checkIn;
  return (
    <section className="mt-6 scroll-mt-20 rounded-xl border border-line bg-white shadow-card" id="participants">
      {banner}
      <div className="grid gap-4 border-b border-line p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
          <CheckInIcon aria-hidden="true" className="size-5 text-ink-subtle" />
          ผู้สมัครและเช็กอิน
        </h2>
        <EventsEntryFinder
          found={listed.length}
          onType={setTyped}
          onView={setViewKey}
          typed={typed}
          view={view.key}
          views={views.map(({ key, label, shows }) => ({ count: shown.filter(shows).length, key, label }))}
        />
      </div>

      <ul className="divide-y divide-line">
        {listed.map((person) => {
          const open = openId === person.id;
          const money = moneyWords(person.payment, { owes: person.owes, stopped: person.status === "cancelled" });
          return (
            <li className="px-4 py-2.5 sm:px-5" data-person={person.id} id={`reg-${person.id}`} key={person.id}>
              <div className="flex items-center gap-3">
                <button aria-expanded={open} className="min-h-12 min-w-0 flex-1 text-left" onClick={() => setOpenId(open ? null : person.id)} type="button">
                  <span className="flex items-center gap-1.5">
                    <span className="font-semibold text-ink">{person.name}</span>
                    <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-ink-subtle transition ${open ? "rotate-180" : ""}`} />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                    {divisions.length ? <span>{person.division && divisions.includes(person.division) ? person.division : "ไม่ระบุประเภท"}</span> : null}
                    {person.group ? <span className="tabular-nums">{person.group}</span> : isPairable(person.status) ? <span>ยังไม่มีก๊วน</span> : null}
                    {plain.includes(person.status) ? null : (
                      <StatusBadge kind="registration" status={person.status}>
                        {registrationStatusLabels[person.status] ?? person.status}
                        {person.queue ? ` ลำดับ ${person.queue}` : ""}
                      </StatusBadge>
                    )}
                  </span>
                </button>
                <DeskButton canRun={canRun} eventId={eventId} onAttend={(action) => attend(person, action)} person={person} today={today} />
              </div>

              {open ? (
                <div className="mb-1.5 mt-2 grid gap-3 rounded-lg bg-canvas p-3 text-sm">
                  <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-ink-muted">
                    <Fact label="โทร">{phoneHref(person.phone) ? <a className="font-medium text-brand-600 hover:underline" href={phoneHref(person.phone)!}>{formatPhone(person.phone)}</a> : formatPhone(person.phone)}</Fact>
                    {person.code ? <Fact label={person.memberId ? "เลขสมาชิก" : "รหัสพนักงาน"}>{person.code}</Fact> : null}
                    {person.ref ? <Fact label="ใบสมัคร">{person.ref}</Fact> : null}
                    {person.handicap ? <Fact label="แต้มต่อ">{person.handicap}</Fact> : null}
                    {person.tee ? <Fact label="ที">{person.tee}</Fact> : null}
                    {money ? <Fact label="ค่าสมัคร">{money.label}</Fact> : null}
                    {person.promoted ? <Fact label="ที่มา">เลื่อนจากคิวสำรอง</Fact> : null}
                  </dl>
                  <div className="flex flex-wrap items-end gap-2">
                    {canRun && divisions.length && holdsSeat(person.status) ? (
                      <label className="block w-44">
                        <span className={fieldLabel}>ประเภท</span>
                        <select
                          className={fieldInput}
                          onChange={(event) => {
                            const division = event.target.value;
                            send(person, { division }, () => setDivision({ division, eventId, registrationId: person.id }));
                          }}
                          value={person.division && divisions.includes(person.division) ? person.division : ""}
                        >
                          <option disabled value="">เลือกประเภท</option>
                          {divisions.map((division) => <option key={division} value={division}>{division}</option>)}
                        </select>
                      </label>
                    ) : null}
                    {person.entry ? <Link className={buttonClass("secondary", "sm")} href={`/admin/events/${eventId}/entries?entry=${person.id}`}>ดูใบสมัคร</Link> : null}
                    {person.memberId ? <Link className={buttonClass("secondary", "sm")} href={`/admin/members/${person.memberId}`}>ข้อมูลสมาชิก</Link> : null}
                    {canRun && isPairable(person.status) && !person.checkedInAt ? (
                      <EventsEntryPress
                        ask={{
                          confirm: "บันทึกว่าไม่มา",
                          message: [`${person.name} จะออกจากก๊วน ถ้ามาทีหลังกด “คืนสถานะ” ได้`, queued && "คิวสำรองไม่เลื่อนเอง กด “ให้ที่นั่ง” ที่ชื่อคนในคิวซึ่งอยู่ที่สนาม"].filter(Boolean).join(" · "),
                        }}
                        onPress={() => attend(person, "no_show")}
                      >
                        ไม่มา
                      </EventsEntryPress>
                    ) : null}
                    {canRun && !["cancelled", "no_show"].includes(person.status) && !person.checkedInAt ? (
                      <EventsEntryPress
                        ask={{ confirm: "ยกเลิกการสมัคร", message: [person.status === "waitlist" ? `${person.name} จะออกจากคิวสำรอง` : `ที่นั่งของ ${person.name} จะไปที่คิวสำรองคนถัดไป`, refundWarning(person.payment)].filter(Boolean).join(" · ") }}
                        onPress={() => attend(person, "cancel")}
                        variant="danger"
                      >
                        ยกเลิกการสมัคร
                      </EventsEntryPress>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {listed.length ? null : (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
          <p className="text-sm text-ink-muted">
            {typed.trim() ? `ไม่พบ “${typed.trim()}” ลองพิมพ์สั้นลง หรือค้นด้วยเบอร์โทร` : people.length ? "ไม่มีรายชื่อในมุมมองนี้" : "ยังไม่มีคนสมัคร ส่งลิงก์ให้ผู้สมัครได้จากส่วน “การรับสมัคร”"}
          </p>
          {typed.trim() && form && canRun ? <Link className={buttonClass("secondary", "sm")} href={`/admin/events/${eventId}/entries?add=1`}>เพิ่มผู้สมัครเอง</Link> : null}
        </div>
      )}

      {people.length ? (
        <div className="flex flex-wrap gap-2 border-t border-line p-4 sm:px-5">
          <a className={buttonClass("secondary", "sm")} href={`${exportPath}?type=participants`}>
            <DownloadIcon aria-hidden="true" className="size-4" />
            รายชื่อทั้งหมด (CSV)
          </a>
          {fee > 0 ? (
            <a className={buttonClass("secondary", "sm")} href={`${exportPath}?type=unpaid`}>
              <DownloadIcon aria-hidden="true" className="size-4" />
              รายชื่อค้างชำระ (CSV)
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Fact({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="flex gap-1.5">
      <dt>{label}</dt>
      <dd className="font-medium tabular-nums text-ink">{children}</dd>
    </div>
  );
}

/** The one thing to do with this person at the desk. */
function DeskButton({ canRun, eventId, onAttend, person, today }: { canRun: boolean; eventId: string; onAttend: (action: AttendanceAction) => void; person: CheckinPerson; today: boolean }) {
  const CheckInIcon = appIcons.checkIn;
  if (person.checkedInAt) {
    return (
      <span className="flex shrink-0 flex-col items-end sm:flex-row sm:items-center sm:gap-3">
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-success">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          <span className="sr-only">เช็กอินแล้ว </span>
          <span className="tabular-nums">{person.checkedInAt}</span>
        </span>
        {canRun ? (
          <button aria-label={`ยกเลิกเช็กอิน ${person.name}`} className="min-h-11 text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-brand-600" onClick={() => onAttend("undo_check_in")} type="button">
            ยกเลิก
          </button>
        ) : null}
      </span>
    );
  }
  if (!canRun) return null;
  if (person.status === "pending_review") return <Link className={`${buttonClass("secondary", "md")} shrink-0`} href={`/admin/events/${eventId}/entries?entry=${person.id}`}>ตรวจสิทธิ์</Link>;
  if (person.status === "waitlist") {
    return (
      <span className="shrink-0">
        <EventsEntryPress
          ask={{ confirm: "ให้ที่นั่ง", message: `${person.name} ได้ที่นั่งทันที ไม่รอลำดับคิว แม้จะเกินจำนวนที่รับ ใช้เมื่อมีคนไม่มาและ ${person.name} อยู่ที่สนามแล้ว`, tone: "primary" }}
          onPress={() => onAttend("seat")}
          size="md"
        >
          ให้ที่นั่ง
        </EventsEntryPress>
      </span>
    );
  }
  if (person.status === "no_show") return <button className={`${buttonClass("secondary", "md")} shrink-0`} onClick={() => onAttend("undo_no_show")} type="button">คืนสถานะ</button>;
  if (!isPairable(person.status)) return null;
  return (
    <button aria-label={`เช็กอิน ${person.name}`} className={`${buttonClass(today ? "primary" : "secondary", "lg")} shrink-0`} onClick={() => onAttend("check_in")} type="button">
      <CheckInIcon aria-hidden="true" className="size-5" />
      เช็กอิน
    </button>
  );
}
