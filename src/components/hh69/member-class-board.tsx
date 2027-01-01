import { ArrowLeft, ArrowRightLeft, Bell, BellOff, CalendarCheck2, MapPin, UserRound } from "lucide-react";
import Link from "next/link";

import { cancelMyClass, leaveMyWait, moveMyGroup, setMyPlaceAlerts, takeMyClass } from "@/app/member/classes/move/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { ClassBoardForm } from "@/components/hh69/member-class-board-form";
import { MemberSection } from "@/components/member-section";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { formatThaiDateShort, formatThaiDateTime } from "@/lib/display";
import {
  type BoardDay,
  FROM_CREDIT,
  type MoveSource,
  type Tap,
  boardAnchor,
  boardDays,
  boardOpen,
  canTakeClasses,
  cancelGivesBack,
  classQueueLines,
  classTime,
  classWhen,
  classTitle,
  freePlaces,
  groupCutoffHours,
  groupName,
  groupTap,
  moveHref,
  moveOutProblem,
  moveSource,
  openPlaces,
  openPlacesAnchor,
  ownClasses,
  placeAlertLines,
  placeAlertsSent,
  ruleLines,
  waitRows,
  waitedInstead,
} from "@/lib/hh69/class-board";
import type { BoardClassRow, BoardGroupRow, ClassBoard } from "@/lib/hh69/self-service";

/** Days shown open when a class is being chosen; the rest open with a tap. */
const OPEN_DAYS = 4;

type BoardProps = { board: ClassBoard; nowMs: number; preview: boolean };

const rowBox = "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left";

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="text-h3 font-semibold text-ink">{children}</h3>;
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="grid list-disc gap-1 pl-5">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

function PlaceAndCoach({ row }: { row: Pick<BoardClassRow, "coach" | "location"> }) {
  if (!row.coach && !row.location) return null;
  return (
    <span className="flex flex-wrap gap-x-3 text-sm text-ink-muted">
      {row.coach ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <UserRound aria-hidden="true" className="size-4 shrink-0" />
          {row.coach}
        </span>
      ) : null}
      {row.location ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <MapPin aria-hidden="true" className="size-4 shrink-0" />
          {row.location}
        </span>
      ) : null}
    </span>
  );
}

const placeLines = (row: Pick<BoardClassRow, "coach" | "location">) => [...(row.coach ? [`ผู้สอน ${row.coach}`] : []), ...(row.location ? [`สถานที่ ${row.location}`] : [])];

// ---------- own classes ----------

function OwnClass({ board, nowMs, preview, row }: BoardProps & { row: BoardClassRow }) {
  const { rules } = board;
  const back = cancelGivesBack(row, nowMs);
  const stay = canTakeClasses(rules) ? moveOutProblem(row, nowMs) : null;
  const waited = waitedInstead(board, row.my_seat);
  const cancelLines = [
    row.is_extra
      ? "คาบพิเศษ ไม่กระทบสิทธิ์เรียน"
      : back
        ? `ได้สิทธิ์คืน 1 ครั้ง${canTakeClasses(rules) ? " นำไปจองคาบอื่นได้" : " ติดต่อเจ้าหน้าที่ชมรมเพื่อจัดคาบใหม่"}`
        : `เลยกำหนดคืนสิทธิ์แล้ว (${formatThaiDateTime(row.free_until)}) ถ้ายกเลิกตอนนี้จะเสียสิทธิ์ 1 ครั้ง`,
    ...(waited ? [`คุณรอคิวย้ายจากคาบนี้ไป ${classWhen(waited)} ${back || board.credit > 0 ? "คิวนั้นยังอยู่ และใช้สิทธิ์ที่เหลือเมื่อได้ที่" : "ถ้ายกเลิก คิวนั้นจะไม่ได้ที่"}`] : []),
  ];
  return (
    <li className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="text-base font-semibold tabular-nums text-ink">{classWhen(row)}</p>
        <p className="text-sm text-ink-muted">{classTitle(row)}</p>
        <PlaceAndCoach row={row} />
        {waited ? <p className="mt-1 text-sm text-ink-muted">รอคิวย้ายไป {classWhen(waited)}</p> : null}
        {stay ? <p className="mt-1 text-sm text-ink-muted">{stay}</p> : row.is_extra ? null : <p className="mt-1 text-sm text-ink-muted">ได้สิทธิ์คืนถึง {formatThaiDateTime(row.free_until)}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {canTakeClasses(rules) && !stay && row.my_seat ? (
          <Link aria-label={`ย้ายคาบ ${classWhen(row)}`} className={buttonClass("secondary", "md")} href={moveHref({ booking: board.booking_id, bypass: preview, from: row.my_seat })}>
            ย้ายคาบนี้
          </Link>
        ) : null}
        {rules.self_cancel ? (
          <ConfirmSubmitButton
            aria-label={`ยกเลิกคาบ ${classWhen(row)}`}
            className={buttonClass("danger", "md")}
            confirmLabel="ยกเลิกคาบนี้"
            details={<Lines lines={cancelLines} />}
            message={`${classTitle(row)} · ${classWhen(row)}`}
            name="seat"
            title="ยกเลิกคาบเรียน"
            value={back && !row.is_extra ? `${row.my_seat}|${row.free_until}` : (row.my_seat ?? "")}
          >
            ยกเลิกคาบ
          </ConfirmSubmitButton>
        ) : null}
      </div>
    </li>
  );
}

function OwnClasses(props: BoardProps) {
  const { board, preview } = props;
  const own = ownClasses(board);
  return (
    <section>
      <Heading>คาบของฉัน</Heading>
      {own.length ? (
        <div className="mt-3">
          <ClassBoardForm action={cancelMyClass} disabled={preview}>
            <input name="booking" type="hidden" value={board.booking_id} />
            <ul className="divide-y divide-line">
              {own.map((row) => (
                <OwnClass key={row.id} {...props} row={row} />
              ))}
            </ul>
          </ClassBoardForm>
        </div>
      ) : (
        <p className="mt-1 text-base text-ink-muted">ไม่มีคาบที่กำลังจะถึง</p>
      )}
      {board.credit > 0 && canTakeClasses(board.rules) ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-brand-50 px-4 py-3">
          <p className="text-base text-ink">เหลือสิทธิ์ที่ยังไม่ได้ลงคาบ {board.credit} ครั้ง</p>
          <Link className={buttonClass("primary", "md")} href={moveHref({ booking: board.booking_id, bypass: preview, from: FROM_CREDIT })}>
            ใช้สิทธิ์ที่เหลือ
          </Link>
        </div>
      ) : null}
    </section>
  );
}

// ---------- choosing a class ----------

function places(row: Pick<BoardClassRow, "capacity" | "taken" | "waiting">, tap: Tap) {
  const free = freePlaces(row);
  if (free) return <StatusBadge tone={tap.kind === "take" ? "success" : "neutral"}>ว่าง {free} ที่</StatusBadge>;
  return <StatusBadge tone={tap.kind === "queue" ? "warning" : "neutral"}>ไม่ว่าง</StatusBadge>;
}

/** `withDate`: outside the list by day, the date is part of the label. */
function ClassChoice({ board, row, source, tap, withDate = false }: { board: ClassBoard; row: BoardClassRow; source: MoveSource; tap: Tap; withDate?: boolean }) {
  const text = (
    <span className="min-w-0">
      <span className="block text-base font-semibold tabular-nums text-ink">{withDate ? classWhen(row) : classTime(row)}</span>
      <PlaceAndCoach row={row} />
      {row.is_extra || row.kind === "makeup" ? <span className="block text-sm text-ink-muted">{classTitle(row)}</span> : null}
      {tap.kind === "no" ? <span className="block text-sm text-ink-muted">{tap.reason}</span> : null}
      {tap.kind === "queue" ? <span className="block text-sm font-medium text-brand-600">{row.waiting ? `เข้าคิว (รออยู่ ${row.waiting} คน)` : "เข้าคิว"}</span> : null}
    </span>
  );
  if (tap.kind === "no") {
    return (
      <div className={`${rowBox} border-line bg-canvas`}>
        {text}
        {row.my_seat ? null : places(row, tap)}
      </div>
    );
  }
  const queue = tap.kind === "queue";
  const old = source.row;
  const waited = old ? waitedInstead(board, old.my_seat) : null;
  const takeLines = old
    ? [`คาบเดิม ${classWhen(old)} จะว่างให้คนอื่นทันที`, ...(waited && waited.id !== row.id ? [`คิวที่รอย้ายจากคาบเดิมไป ${classWhen(waited)} จะไม่ได้ที่`] : [])]
    : [row.is_extra ? "คาบพิเศษ ไม่ใช้สิทธิ์เรียน" : "ใช้สิทธิ์ 1 ครั้ง"];
  return (
    <ConfirmSubmitButton
      className={`${rowBox} bg-white transition hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60 ${queue ? "border-line" : "border-success/40"}`}
      confirmLabel={queue ? "เข้าคิว" : old ? "ย้ายคาบ" : "จองคาบนี้"}
      details={
        <Lines
          lines={[...(queue ? classQueueLines(board.rules, source, row) : takeLines), ...placeLines(row)]}
        />
      }
      message={queue ? `${classWhen(row)} ไม่ว่าง คุณจะเป็นคิวที่ ${tap.position}` : `${old ? "ย้ายไป" : "จอง"} ${classWhen(row)}`}
      name="target"
      title={queue ? "เข้าคิวรอคาบนี้" : old ? "ย้ายคาบเรียน" : "จองคาบเรียน"}
      tone="primary"
      value={`${queue ? "queue" : "take"}:${row.id}`}
    >
      {text}
      {places(row, tap)}
    </ConfirmSubmitButton>
  );
}

const daySummary = (day: BoardDay) => (day.free ? `ว่าง ${day.free} คาบ` : day.choices ? "เข้าคิวได้" : "เลือกไม่ได้");

function ClassPicker({ board, nowMs, preview, source }: BoardProps & { source: MoveSource }) {
  const days = boardDays(board, source, nowMs);
  const open = new Set(days.filter((day) => day.choices).slice(0, OPEN_DAYS).map((day) => day.date));
  return (
    <section aria-labelledby="pick" className="grid gap-4">
      <div className="rounded-lg bg-brand-50 px-4 py-3">
        <h3 className="scroll-mt-4 text-h3 font-semibold text-ink" id="pick">
          {source.row ? "เลือกคาบใหม่" : "เลือกคาบที่จะใช้สิทธิ์"}
        </h3>
        <p className="mt-0.5 text-sm text-ink-muted">{source.row ? `กำลังย้าย ${classTitle(source.row)} · ${classWhen(source.row)}` : `เหลือสิทธิ์ ${board.credit} ครั้ง`}</p>
        <Link className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-base font-semibold text-brand-600 underline-offset-4 hover:underline" href={moveHref({ booking: board.booking_id, bypass: preview })}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          ไม่เลือกแล้ว
        </Link>
      </div>
      {open.size ? null : <p className="text-base text-ink-muted">ตอนนี้ยังไม่มีคาบที่เลือกได้</p>}
      <ClassBoardForm action={takeMyClass} disabled={preview}>
        <input name="booking" type="hidden" value={board.booking_id} />
        <input name="from" type="hidden" value={source.row?.my_seat ?? FROM_CREDIT} />
        <div className="grid gap-2">
          {days.map((day) => (
            <details className="rounded-lg border border-line" key={day.date} open={open.has(day.date)}>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="text-base font-semibold text-ink">{day.label}</span>
                <span className="text-sm text-ink-muted">{daySummary(day)}</span>
              </summary>
              <ul className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
                {day.items.map(({ row, tap }) => (
                  <li className="min-w-0" key={row.id}>
                    <ClassChoice board={board} row={row} source={source} tap={tap} />
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </ClassBoardForm>
      <p className="text-sm text-ink-muted">ชื่อของผู้เรียนคนอื่นไม่แสดงในหน้านี้</p>
    </section>
  );
}

// ---------- free places now ----------

/** Places the learner could take now: where a notice about one opens. Nothing when there are none. */
function OpenPlaces({ board, nowMs, preview }: BoardProps) {
  if (!canTakeClasses(board.rules)) return null;
  const rows = openPlaces(board, nowMs);
  if (!rows.length) return null;
  const withCredit = board.credit > 0;
  return (
    <section aria-labelledby={openPlacesAnchor(board.booking_id)} className="rounded-lg border border-success/40 bg-success-bg/40 p-4" data-open-places>
      <h3 className="scroll-mt-4 text-h3 font-semibold text-ink" id={openPlacesAnchor(board.booking_id)}>
        ที่ว่างให้ลงตอนนี้
      </h3>
      <p className="mt-0.5 text-sm text-ink-muted">
        {withCredit ? `ใครลงก่อนได้ก่อน เหลือสิทธิ์ ${board.credit} ครั้ง` : "ไม่มีสิทธิ์เหลือ ถ้าจะมาคาบเหล่านี้ กด \"ย้ายคาบนี้\" ที่คาบเดิมของคุณด้านล่าง"}
      </p>
      {withCredit ? (
        <div className="mt-3">
          <ClassBoardForm action={takeMyClass} disabled={preview}>
            <input name="booking" type="hidden" value={board.booking_id} />
            <input name="from" type="hidden" value={FROM_CREDIT} />
            <ul className="grid gap-2 sm:grid-cols-2">
              {rows.map((row) => (
                <li className="min-w-0" key={row.id}>
                  <ClassChoice board={board} row={row} source={{ row: null }} tap={{ kind: "take" }} withDate />
                </li>
              ))}
            </ul>
          </ClassBoardForm>
        </div>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {rows.map((row) => (
            <li className={`${rowBox} min-w-0 border-line bg-white`} key={row.id}>
              <span className="min-w-0">
                <span className="block text-base font-semibold tabular-nums text-ink">{classWhen(row)}</span>
                <PlaceAndCoach row={row} />
                {row.kind === "makeup" ? <span className="block text-sm text-ink-muted">{classTitle(row)}</span> : null}
              </span>
              <StatusBadge tone="neutral">ว่าง {freePlaces(row)} ที่</StatusBadge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The learner turns the notices about free places on or off. */
function PlaceAlerts({ board, preview }: BoardProps) {
  if (!placeAlertsSent(board)) return null;
  const off = Boolean(board.alerts?.off);
  return (
    <section>
      <Heading>แจ้งเตือนเมื่อมีที่ว่าง</Heading>
      <p className="mt-1 text-sm text-ink-muted">{placeAlertLines(board).join(" ")}</p>
      <div className="mt-2">
        <ClassBoardForm action={setMyPlaceAlerts} disabled={preview}>
          <input name="booking" type="hidden" value={board.booking_id} />
          <button className={buttonClass("secondary", "md")} name="wanted" type="submit" value={off ? "on" : "off"}>
            {off ? <Bell aria-hidden="true" className="size-4" /> : <BellOff aria-hidden="true" className="size-4" />}
            {off ? "เปิดการแจ้งเตือนที่ว่าง" : "ปิดการแจ้งเตือนที่ว่าง"}
          </button>
        </ClassBoardForm>
      </div>
    </section>
  );
}

// ---------- the whole group ----------

function GroupChoice({ board, group }: { board: ClassBoard; group: BoardGroupRow }) {
  const tap = groupTap(board, group);
  const queue = tap.kind === "queue";
  const swapping = board.classes.some((row) => row.my_wait?.give_up_seat);
  const next = group.next_at ? formatThaiDateShort(group.next_at) : null;
  const cutoff = groupCutoffHours(board.rules);
  return (
    <li className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="text-base font-semibold tabular-nums text-ink">{groupName(group)}</p>
        <PlaceAndCoach row={group} />
        {next ? <p className="text-sm text-ink-muted">ครั้งถัดไป {next}</p> : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          {group.own ? <StatusBadge tone="info">กลุ่มของคุณ</StatusBadge> : places(group, tap)}
          {tap.kind === "no" && !group.own ? <span>{tap.reason}</span> : null}
          {group.waiting && !group.my_wait && !group.own ? <span>รอคิวอยู่ {group.waiting} คน</span> : null}
        </div>
      </div>
      {tap.kind === "no" ? null : (
        <ConfirmSubmitButton
          aria-label={`${queue ? "เข้าคิวกลุ่ม" : "ย้ายไปกลุ่ม"} ${groupName(group)}`}
          className={`${buttonClass("secondary", "md")} justify-self-start`}
          confirmLabel={queue ? "เข้าคิว" : "ย้ายกลุ่ม"}
          details={
            <Lines
              lines={[
                ...placeLines(group),
                ...(next ? [`ครั้งถัดไปของกลุ่มนี้ ${next}`] : []),
                ...(queue
                  ? [
                      "เมื่อมีที่ว่าง ระบบย้ายคนแรกในคิวให้เองทันที",
                      ...(cutoff ? [`ถ้าเหลือเวลาไม่ถึง ${cutoff} ชม. ก่อนคาบถัดไป ระบบจะย้ายให้หลังคาบนั้น`] : []),
                      "ระหว่างรอ คุณยังเรียนกลุ่มเดิมตามปกติ",
                    ]
                  : ["ย้ายทันที คาบที่เหลือของกลุ่มเดิมเปลี่ยนเป็นของกลุ่มนี้", "คาบที่เรียนไปแล้วยังอยู่ครบ", ...(group.full_classes ? [`กลุ่มนี้มี ${group.full_classes} คาบที่เต็มแล้ว คุณจะไม่ได้ลงคาบนั้น สิทธิ์ยังอยู่ให้เลือกคาบอื่น`] : []), ...(swapping ? ["คิวที่รอย้ายจากคาบของกลุ่มเดิมจะไม่ได้ที่"] : [])]),
              ]}
            />
          }
          message={queue ? `กลุ่ม${groupName(group)} ไม่ว่าง คุณจะเป็นคิวที่ ${tap.position}` : `ย้ายไปเรียน${groupName(group)}`}
          name="target"
          title={queue ? "เข้าคิวรอกลุ่มนี้" : "ย้ายทั้งกลุ่ม"}
          tone="primary"
          value={`${queue ? "queue" : "take"}:${group.id}`}
        >
          {queue ? "เข้าคิว" : "ย้ายมากลุ่มนี้"}
        </ConfirmSubmitButton>
      )}
    </li>
  );
}

function Groups({ board, preview }: BoardProps) {
  const groups = [...board.groups].sort((a, b) => Number(b.own) - Number(a.own));
  return (
    <section>
      <Heading>ย้ายทั้งกลุ่ม</Heading>
      <p className="mt-0.5 text-sm text-ink-muted">เปลี่ยนวัน เวลา หรือผู้สอนของทุกคาบที่เหลือ</p>
      {groups.some((group) => !group.own) ? (
        <div className="mt-3">
          <ClassBoardForm action={moveMyGroup} disabled={preview}>
            <input name="booking" type="hidden" value={board.booking_id} />
            <ul className="divide-y divide-line">
              {groups.map((group) => (
                <GroupChoice board={board} group={group} key={group.id} />
              ))}
            </ul>
          </ClassBoardForm>
        </div>
      ) : (
        <p className="mt-2 text-base text-ink-muted">ไม่มีกลุ่มอื่นที่ย้ายไปได้</p>
      )}
    </section>
  );
}

// ---------- queues and rules ----------

function Waits({ board, nowMs, preview }: BoardProps) {
  const rows = waitRows(board, nowMs);
  const hidden = board.waits - rows.length;
  if (!rows.length && hidden <= 0) return null;
  return (
    <section>
      <Heading>คิวที่รออยู่</Heading>
      <div className="mt-3">
        <ClassBoardForm action={leaveMyWait} disabled={preview}>
          <input name="booking" type="hidden" value={board.booking_id} />
          <ul className="divide-y divide-line">
            {rows.map((wait) => (
              <li className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center" key={wait.id}>
                <div className="min-w-0">
                  <p className="text-base font-semibold tabular-nums text-ink">{wait.title}</p>
                  <p className={`text-sm ${wait.stuck ? "text-warning" : "text-ink-muted"}`}>{wait.note}</p>
                  <StatusBadge className="mt-1.5" tone="warning">
                    คิวที่ {wait.position}
                  </StatusBadge>
                </div>
                <ConfirmSubmitButton
                  aria-label={`ออกจากคิว ${wait.title}`}
                  className={`${buttonClass("danger", "md")} justify-self-start`}
                  confirmLabel="ออกจากคิว"
                  message={`${wait.title} ถ้าเข้าคิวใหม่จะต้องต่อท้าย`}
                  name="wait"
                  title="ออกจากคิว"
                  value={wait.id}
                >
                  ออกจากคิว
                </ConfirmSubmitButton>
              </li>
            ))}
          </ul>
        </ClassBoardForm>
      </div>
      {hidden > 0 ? <p className="mt-2 text-sm text-ink-muted">มีอีก {hidden} คิวนอกช่วงของกลุ่มคุณ ติดต่อเจ้าหน้าที่ชมรมถ้าต้องการออกจากคิว</p> : null}
    </section>
  );
}

/** One project of the member: their classes, moving, queues and the project's rules. */
export function MemberClassBoard({ from, ...props }: BoardProps & { from?: string }) {
  const { board, nowMs } = props;
  const source = moveSource(board, from, nowMs);
  return (
    <MemberSection className="scroll-mt-4" icon={source ? ArrowRightLeft : CalendarCheck2} id={boardAnchor(board.booking_id)} title={board.project}>
      {!boardOpen(board.rules) ? (
        <p className="text-base text-ink-muted">โครงการนี้เจ้าหน้าที่เป็นผู้จัดคาบให้ ถ้ามาไม่ได้หรือต้องการเปลี่ยนกลุ่ม ติดต่อเจ้าหน้าที่ชมรม</p>
      ) : source ? (
        <ClassPicker {...props} source={source} />
      ) : (
        <div className="grid gap-6">
          {from ? <p className="rounded-lg bg-warning-bg px-4 py-3 text-base text-warning" id="pick">คาบที่เลือกไว้ย้ายไม่ได้แล้ว เลือกใหม่จากรายการด้านล่าง</p> : null}
          <OpenPlaces {...props} />
          <OwnClasses {...props} />
          <Waits {...props} />
          {board.rules.self_move ? <Groups {...props} /> : null}
          <PlaceAlerts {...props} />
          <section>
            <Heading>กติกาของโครงการ</Heading>
            <div className="mt-2 text-sm text-ink-muted">
              <Lines lines={ruleLines(board.rules)} />
            </div>
          </section>
        </div>
      )}
    </MemberSection>
  );
}
