import type { LucideIcon } from "lucide-react";
import { CalendarClock, MapPin, UserPlus, UsersRound } from "lucide-react";
import Link from "next/link";

import { cancelEventRegistration, registerForEvent, uploadEventPaymentProof } from "@/app/member/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { MemberSection } from "@/components/member-section";
import { PaymentSlipInput } from "@/components/payment-slip-input";
import { PromptPayPaymentCard } from "@/components/promptpay-payment-card";
import { SubmitButton } from "@/components/submit-button";
import { DateTimeField } from "@/components/ui/date-fields";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatBaht, formatFee, formatThaiDateLong, formatThaiDateShort, formatThaiDateTime, formatThaiTime } from "@/lib/display";
import { usesEntryForm } from "@/lib/entries/labels";
import { type EntrySituation, entryFull, entryWindow } from "@/lib/entries/state";
import { appIcons } from "@/lib/icons";
import { type MyEvent, eventState, myEventLink, needsAction, refundNote } from "@/lib/members/my-events";
import type { PaymentSettings } from "@/lib/payments/settings";

// The events of the member page: what this person has to do, their next one, the ones they signed
// up for and the ones they can still enter. Past events stand in "ประวัติการสมัคร".

/** Shown wherever an event or lesson has no venue yet. */
export const NO_VENUE = "รอแจ้งสนาม";

const textLink = "font-semibold text-brand-600 underline underline-offset-4";
const todoLink = `${buttonClass("secondary", "md")} mt-3`;

/** Icon + one line of detail (date, venue, coach …). `label` names the icon for screen readers. */
export function Meta({ children, icon: Icon, label }: { children: React.ReactNode; icon: LucideIcon; label?: string }) {
  return (
    <p className="flex items-start gap-2">
      <Icon className="mt-1 size-4 shrink-0 text-ink-subtle" aria-hidden="true" />
      <span className="min-w-0">
        {label ? <span className="sr-only">{label}: </span> : null}
        {children}
      </span>
    </p>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-canvas px-4 py-4 text-sm text-ink-muted">{children}</p>;
}

/** One thing the member has to do, with the button or form that does it. */
export function TodoItem({ children, icon: Icon, title }: { children?: React.ReactNode; icon: LucideIcon; title: React.ReactNode }) {
  return (
    <li className="flex gap-3 py-4 first:pt-0 last:pb-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold text-ink">{title}</p>
        {children ? <div className="mt-1 text-sm text-ink-muted">{children}</div> : null}
      </div>
    </li>
  );
}

/** For "สิ่งที่ต้องทำ": an entry to correct or a slip to send, one item per event. */
export function EventTodos({ events, paymentSettings }: { events: MyEvent[]; paymentSettings: PaymentSettings | null }) {
  return events.filter(needsAction).map((event) =>
    event.situation === "returned" ? (
      <TodoItem icon={appIcons.edit} key={event.id} title={`แก้ไขใบสมัคร ${event.name}`}>
        {event.reason ? <p className="font-semibold text-ink">{event.reason}</p> : null}
        <p>แก้แล้วกดส่ง ชมรมจะตรวจให้อีกครั้ง</p>
        <a className={todoLink} href={`/api/member/entry/${event.id}`}>
          แก้ไขใบสมัคร
        </a>
      </TodoItem>
    ) : (
      <TodoItem icon={appIcons.payments} key={event.id} title={`แนบสลิปค่าสมัคร ${event.name}`}>
        <p>
          ยอดโอน <span className="font-semibold tabular-nums text-ink">{formatBaht(event.fee)}</span> · {formatThaiDateShort(event.date)}
        </p>
        {event.pay === "refused" ? (
          <p className="mt-1 font-medium text-danger">สลิปเดิมไม่ผ่านการตรวจ ถ้าโอนแล้วไม่ต้องโอนซ้ำ แนบสลิปที่ถูกต้องได้เลย</p>
        ) : null}
        {event.onForm ? (
          <Link className={todoLink} href={`/member/events/${event.id}#payment`}>
            แนบสลิป
          </Link>
        ) : (
          <>
            <PromptPayPaymentCard amount={event.fee} className="mt-3" description={`ค่าสมัคร ${event.name}`} settings={paymentSettings} />
            <form action={uploadEventPaymentProof} className="mt-3 grid gap-3 sm:grid-cols-2 sm:items-start">
              <input name="registrationId" type="hidden" value={event.id} />
              <PaymentSlipInput name="paymentProof" purpose="event" required />
              <DateTimeField defaultTime="12:00" label="วันและเวลาที่โอน" name="transferredAt" />
              <SubmitButton className={`${buttonClass("primary", "lg")} w-full sm:col-span-2 sm:w-fit`} pendingText="กำลังส่งสลิป...">
                <appIcons.upload className="size-4" aria-hidden="true" /> ส่งสลิป
              </SubmitButton>
            </form>
          </>
        )}
      </TodoItem>
    ),
  );
}

/** What happens next while the person waits. What they have to do themselves is under "สิ่งที่ต้องทำ". */
const waiting: Partial<Record<EntrySituation, string>> = {
  awaiting_results: "ผลจะขึ้นเมื่อชมรมประกาศ",
  draw: "ก๊วนและเวลาออกตัวจะแจ้งที่นี่เมื่อจัดก๊วนแล้ว",
  review: "ชมรมกำลังตรวจ ผลจะแจ้งที่นี่",
  slip_review: "ได้รับสลิปแล้ว เจ้าหน้าที่กำลังตรวจ",
  waitlist: "มีที่ว่างจะเลื่อนให้และแจ้งให้ทราบ",
};

function EventNote({ event }: { event: MyEvent }) {
  if (needsAction(event)) {
    const returned = event.situation === "returned";
    return (
      <p className="mt-1.5 text-sm font-medium text-warning">
        {returned ? "ชมรมขอให้แก้ไขใบสมัคร" : event.pay === "refused" ? "ต้องแนบสลิปใหม่" : "ยังไม่ได้แนบสลิป"}{" "}
        <a className={textLink} href="#todo">
          {returned ? "แก้ไขใบสมัคร" : "แนบสลิป"}
        </a>
      </p>
    );
  }
  const text = [event.reason && `เหตุผล: ${event.reason}`, refundNote(event)].filter(Boolean).join(" · ") || waiting[event.situation];
  return text ? <p className="mt-1.5 text-sm text-ink-muted">{text}</p> : null;
}

const groupText = ({ no, startHole, teeTime }: NonNullable<MyEvent["group"]>) =>
  [`ก๊วน ${no}`, teeTime && `ออกตัว ${formatThaiTime(teeTime)}`, startHole && `หลุม ${startHole}`].filter(Boolean).join(" · ");

function EventHead({ event, quiet = false }: { event: MyEvent; quiet?: boolean }) {
  const state = eventState(event);
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <p className={quiet ? "flex min-w-0 items-start gap-1.5 text-sm font-medium text-ink-muted" : "min-w-0 font-semibold text-ink"}>
        {quiet ? <appIcons.events className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : null}
        {event.name}
      </p>
      <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
    </div>
  );
}

/** The event in "นัดครั้งถัดไป": when, where and with whom; the rest is on its own page. */
export function NextEvent({ event, query }: { event: MyEvent; query: string }) {
  const { href, label } = myEventLink(event);
  const time = event.group?.teeTime ?? event.teeOff;
  return (
    <>
      <EventHead event={event} quiet />
      <p className="mt-2 text-h3 font-semibold text-ink">{formatThaiDateLong(event.date)}</p>
      {time ? (
        <p className="text-h3 font-semibold tabular-nums text-brand-600">
          {event.group?.teeTime ? "ออกตัว" : "ออกรอบ"} {formatThaiTime(time)}
        </p>
      ) : null}
      <div className="mt-2 grid gap-1 text-base text-ink-muted">
        <Meta icon={MapPin} label="สนาม">
          {event.venue || NO_VENUE}
        </Meta>
        {event.group ? (
          <Meta icon={UsersRound} label="ก๊วน">
            {groupText(event.group)}
          </Meta>
        ) : null}
      </div>
      <EventNote event={event} />
      <Link className={`${buttonClass("secondary", "lg")} mt-4 w-full sm:w-auto`} href={href + query}>
        {label}
      </Link>
    </>
  );
}

function MyEventItem({ event, query }: { event: MyEvent; query: string }) {
  const { href, label } = myEventLink(event);
  return (
    <li className="py-4 first:pt-0" data-my-event={event.id}>
      <EventHead event={event} />
      <div className="mt-1.5 grid gap-1 text-sm text-ink-muted">
        <Meta icon={appIcons.calendar} label="วันที่">
          {formatThaiDateShort(event.date)}
          {!event.group?.teeTime && event.teeOff ? ` · ออกรอบ ${formatThaiTime(event.teeOff)}` : ""}
        </Meta>
        {event.group ? (
          <Meta icon={UsersRound} label="ก๊วน">
            <span className="font-medium tabular-nums text-ink">{groupText(event.group)}</span>
          </Meta>
        ) : null}
      </div>
      <EventNote event={event} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link className={buttonClass("secondary", "md")} href={href + query}>
          {label}
          <span className="sr-only"> {event.name}</span>
        </Link>
        {event.cancel === "self" ? (
          <form action={cancelEventRegistration}>
            <input name="registrationId" type="hidden" value={event.id} />
            <ConfirmSubmitButton
              className={buttonClass("danger", "md")}
              confirmLabel="ยกเลิกการสมัคร"
              message={`ยกเลิกการสมัคร “${event.name}” ใช่หรือไม่ ที่ของคุณจะเป็นของคนถัดไป`}
              title="ยกเลิกการสมัครกิจกรรม"
            >
              ยกเลิกการสมัคร
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </div>
      {event.cancel === "ask" ? <p className="mt-2 text-sm text-ink-subtle">ส่งสลิปแล้ว ติดต่อเจ้าหน้าที่เพื่อยกเลิก</p> : null}
    </li>
  );
}

/** An event that takes sign-ups, as the member page reads it. */
export type OpenEvent = {
  capacity: number | null;
  entry_close_at: string | null;
  entry_mode: string;
  entry_open_at: string | null;
  entry_slug: string | null;
  event_date: string;
  id: string;
  member_price: number | string | null;
  name: string;
  tee_off_time: string | null;
  venue: string | null;
};

/** From event_seat_counts. */
export type SeatCount = { event_id: string; seats: number; waitlist: number };

/** "สมัคร" with one press, after a last look at the details. */
function RegisterForm({ event, full }: { event: OpenEvent; full: boolean }) {
  const Icon = full ? appIcons.waitlist : UserPlus;
  return (
    <form action={registerForEvent} className="w-full sm:w-auto">
      <input name="eventId" type="hidden" value={event.id} />
      <ConfirmSubmitButton
        className={`${buttonClass("primary", "lg")} w-full`}
        confirmLabel={full ? "ต่อคิวสำรอง" : "สมัคร"}
        details={
          <>
            <dl className="grid gap-1.5 rounded-lg bg-canvas p-3">
              <div>
                <dt className="sr-only">กิจกรรม</dt>
                <dd className="font-semibold text-ink">{event.name}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-ink-subtle">วันที่</dt>
                <dd>
                  {formatThaiDateLong(event.event_date)}
                  {event.tee_off_time ? ` · ออกรอบ ${formatThaiTime(event.tee_off_time)}` : ""}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-ink-subtle">สนาม</dt>
                <dd>{event.venue || NO_VENUE}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-ink-subtle">ค่าสมัคร</dt>
                <dd className="font-semibold tabular-nums text-ink">{formatFee(event.member_price)}</dd>
              </div>
            </dl>
            {Number(event.member_price) > 0 && !full ? <p className="mt-2">หลังสมัคร แนบสลิปโอนเงินในหน้านี้</p> : null}
          </>
        }
        message={full ? "กิจกรรมเต็มแล้ว จะได้อยู่ในคิวสำรอง มีที่ว่างจะเลื่อนให้และแจ้งให้ทราบ" : "ตรวจรายละเอียดก่อนสมัคร"}
        title={full ? "ยืนยันต่อคิวสำรอง" : "ยืนยันสมัครกิจกรรม"}
        tone="primary"
      >
        <Icon className="size-4" aria-hidden="true" />
        {full ? "ต่อคิวสำรอง" : "สมัครกิจกรรม"}
      </ConfirmSubmitButton>
    </form>
  );
}

function OpenEventItem({ canRegister, counts, event }: { canRegister: boolean; counts: SeatCount | undefined; event: OpenEvent }) {
  const byForm = usesEntryForm(event.entry_mode);
  const phase = entryWindow({ entryCloseAt: event.entry_close_at, entryOpenAt: event.entry_open_at, eventDate: event.event_date, status: "open" });
  const full = entryFull({ capacity: event.capacity, seats: counts?.seats ?? 0 });
  const when = !byForm
    ? null
    : phase === "not_yet"
      ? `เปิดรับสมัคร ${formatThaiDateTime(event.entry_open_at)}`
      : phase === "closed"
        ? "ปิดรับสมัครแล้ว"
        : event.entry_close_at && `สมัครได้ถึง ${formatThaiDateTime(event.entry_close_at)}`;
  return (
    <li className="rounded-lg border border-line p-4" data-open-event={event.id}>
      <p className="text-h3 font-semibold text-ink">{event.name}</p>
      <div className="mt-2 grid gap-1 text-sm text-ink-muted">
        <Meta icon={appIcons.calendar} label="วันที่">
          {formatThaiDateShort(event.event_date)}
          {event.tee_off_time ? ` · ออกรอบ ${formatThaiTime(event.tee_off_time)}` : ""}
        </Meta>
        <Meta icon={MapPin} label="สนาม">
          {event.venue || NO_VENUE}
        </Meta>
        {event.capacity ? (
          <Meta icon={UsersRound} label="จำนวนที่รับ">
            <span className="tabular-nums">
              รับ {event.capacity} คน
              {!counts ? "" : full ? ` · เต็มแล้ว (สำรอง ${counts.waitlist} คน)` : ` · เหลือ ${event.capacity - counts.seats} ที่`}
            </span>
          </Meta>
        ) : null}
        {when ? (
          <Meta icon={CalendarClock} label="ช่วงรับสมัคร">
            <span className={phase === "open" ? "" : "font-medium text-ink"}>{when}</span>
          </Meta>
        ) : null}
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-base text-ink-muted">
          ค่าสมัคร <span className="font-semibold tabular-nums text-ink">{formatFee(event.member_price)}</span>
        </p>
        {byForm ? (
          // Everybody with the link may enter a form_public event, so also somebody still waiting for approval.
          phase !== "open" || canRegister || event.entry_mode === "form_public" ? (
            <Link className={`${buttonClass(phase === "open" ? "primary" : "secondary", "lg")} w-full sm:w-auto`} href={`/apply/${event.entry_slug}`}>
              {phase !== "open" ? "ดูรายละเอียด" : full ? "ต่อคิวสำรอง" : "กรอกใบสมัคร"}
              <span className="sr-only"> {event.name}</span>
            </Link>
          ) : null
        ) : canRegister ? (
          <RegisterForm event={event} full={full} />
        ) : null}
      </div>
    </li>
  );
}

/** "กิจกรรมออกรอบ": first what this person signed up for, then what they can still enter. */
export function MemberEventsSection({
  canRegister,
  mine,
  open,
  preview,
  query,
  seats,
}: {
  /** An approved member. */
  canRegister: boolean;
  /** Still ahead, the next thing to do first. */
  mine: MyEvent[];
  /** Not signed up for yet. */
  open: OpenEvent[];
  preview: boolean;
  /** "?bypass=…" in the preview, else empty. */
  query: string;
  seats: SeatCount[];
}) {
  const needsApproval = !canRegister && open.some((event) => event.entry_mode !== "form_public");
  return (
    <MemberSection
      description={preview ? "โหมดทดลอง สมัครจริงไม่ได้" : needsApproval ? "สมัครได้เมื่อสมาชิกได้รับการอนุมัติแล้ว" : undefined}
      icon={appIcons.events}
      id="events"
      title="กิจกรรมออกรอบ"
    >
      {mine.length ? (
        <div className="mb-6">
          <h3 className="text-base font-semibold text-ink">ที่สมัครไว้</h3>
          <ul className="mt-3 divide-y divide-line">
            {mine.map((event) => (
              <MyEventItem event={event} key={event.id} query={query} />
            ))}
          </ul>
        </div>
      ) : null}

      <h3 className="text-base font-semibold text-ink">เปิดรับสมัคร</h3>
      <div className="mt-2">
        {open.length ? (
          <ul className="grid gap-3">
            {open.map((event) => (
              <OpenEventItem canRegister={canRegister} counts={seats.find((row) => row.event_id === event.id)} event={event} key={event.id} />
            ))}
          </ul>
        ) : (
          <EmptyNote>{mine.length ? "ไม่มีกิจกรรมอื่นที่เปิดรับสมัครตอนนี้" : "ยังไม่มีกิจกรรมที่เปิดรับสมัคร ติดตามประกาศจากชมรม"}</EmptyNote>
        )}
      </div>
    </MemberSection>
  );
}
