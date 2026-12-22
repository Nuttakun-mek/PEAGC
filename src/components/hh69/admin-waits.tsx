import { ArrowRight } from "lucide-react";

import { hh69DropWait, hh69ReturnLateCredit, hh69SeatWait } from "@/app/admin/enroll/waits-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime, orUnset } from "@/lib/display";
import { type MoveEntry, type WaitQueue, needsStaff, waitResult } from "@/lib/hh69/waits";

/** Who waits for one class or group, in order, with จัดให้เรียน (when there is a place) and นำออกจากคิว. */
export function Hh69WaitPeople({ disabled, queue, returnTo }: { disabled: boolean; queue: WaitQueue; returnTo?: string }) {
  const hidden = (id: string) => (
    <>
      <input name="cohortId" type="hidden" value={queue.cohortId} />
      <input name="waitId" type="hidden" value={id} />
      {returnTo ? <input name="returnTo" type="hidden" value={returnTo} /> : null}
    </>
  );
  return (
    <>
      {queue.note ? <p className="mt-2 text-sm font-medium text-warning">{queue.note}</p> : null}
      <ol className="mt-2 divide-y divide-line">
        {queue.people.map((person, index) => (
          <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={person.id}>
            <div className="min-w-0 grow basis-60 text-sm">
              <p className="font-semibold text-ink">
                <span className="tabular-nums text-ink-muted">{index + 1}.</span> {person.name}
              </p>
              <p className="tabular-nums text-ink-muted">รอตั้งแต่ {formatThaiDateTime(person.since)}</p>
              {person.givesUp ? <p className="tabular-nums text-ink-muted">ได้ที่แล้วจะออกจาก{person.givesUp}</p> : null}
              {person.why ? <p className="font-medium text-warning">{person.why}</p> : null}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {queue.free ? (
                <form action={hh69SeatWait}>
                  {hidden(person.id)}
                  <SubmitButton aria-label={`จัดให้เรียน: ${person.name}`} className={buttonClass("primary", "md")} disabled={disabled}>
                    จัดให้เรียน
                  </SubmitButton>
                </form>
              ) : null}
              <form action={hh69DropWait}>
                {hidden(person.id)}
                <ConfirmSubmitButton
                  aria-label={`นำออกจากคิว: ${person.name}`}
                  className={buttonClass("danger", "md")}
                  confirmLabel="นำออกจากคิว"
                  details={<p>{queue.label}</p>}
                  disabled={disabled}
                  message={`นำ ${person.name} ออกจากคิวนี้ ถ้าจะรออีกต้องต่อคิวใหม่`}
                  title="นำออกจากคิว"
                >
                  นำออกจากคิว
                </ConfirmSubmitButton>
              </form>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function QueueCard({ disabled, queue }: { disabled: boolean; queue: WaitQueue }) {
  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 className="text-base font-semibold tabular-nums text-ink">{queue.label}</h3>
          <p className="text-sm text-ink-muted">{orUnset(queue.coach, "ยังไม่ระบุผู้สอน")}</p>
        </div>
        <StatusBadge tone={queue.free ? "warning" : "neutral"}>
          {queue.free ? `ว่าง ${queue.free} ที่` : "เต็ม"} · รอ {queue.people.length} คน
        </StatusBadge>
      </div>
      <Hh69WaitPeople disabled={disabled} queue={queue} />
    </li>
  );
}

/** คิวและประวัติย้าย: free places the system will not hand out, the rest of the queue, and who moved where. */
export function Hh69AdminWaits({ cohortId, disabled, moves, queues, ready, status }: { cohortId: string; disabled: boolean; moves: MoveEntry[]; queues: WaitQueue[]; /** false until the database has the queue */ ready: boolean; status: string | undefined }) {
  const result = status?.startsWith("wait-") ? waitResult(status.slice(5)) : null;
  const now = queues.filter(needsStaff);
  const later = queues.filter((queue) => !needsStaff(queue));
  return (
    <section className="mt-6 grid scroll-mt-24 gap-6" id="waits">
      {result ? (
        <StatusBanner floating tone={result.done ? "success" : "error"}>
          {result.text}
        </StatusBanner>
      ) : null}
      {!ready ? (
        <StatusBanner tone="warning">คิวรอและประวัติย้ายยังใช้ไม่ได้ ต้องอัปเดตฐานข้อมูลก่อน</StatusBanner>
      ) : (
        <>
          {now.length ? (
            <section aria-labelledby="waits-now">
              <h2 className="text-h3 font-semibold text-ink" id="waits-now">
                รอเจ้าหน้าที่จัด
              </h2>
              <p className="mt-0.5 text-sm text-ink-muted">มีที่ว่างและมีคนรอ แต่ระบบไม่จัดให้เอง เลือกคนที่จะให้เรียนได้เลย</p>
              <ul className="mt-3 grid gap-3">
                {now.map((queue) => (
                  <QueueCard disabled={disabled} key={queue.targetId} queue={queue} />
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="waits-later">
            <h2 className="text-h3 font-semibold text-ink" id="waits-later">
              คิวรอ
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">เมื่อมีที่ว่าง ระบบจัดให้คนแรกในคิวเอง</p>
            {later.length ? (
              <ul className="mt-3 grid gap-3">
                {later.map((queue) => (
                  <QueueCard disabled={disabled} key={queue.targetId} queue={queue} />
                ))}
              </ul>
            ) : (
              <p className={`${card} mt-3 text-sm text-ink-muted`}>{now.length ? "ไม่มีคิวอื่น" : "ยังไม่มีใครรอคิว เปิดหรือปิดคิวรอได้ที่แท็บตั้งค่า หัวข้อกติกาสำหรับผู้เรียน"}</p>
            )}
          </section>

          <section aria-labelledby="waits-moves" className={card}>
            <h2 className="text-h3 font-semibold text-ink" id="waits-moves">
              ประวัติย้าย
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">ล่าสุดไม่เกิน 100 รายการ</p>
            {moves.length ? (
              <ul className="mt-3 divide-y divide-line">
                {moves.map((move) => (
                  <li className="grid gap-x-4 gap-y-0.5 py-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)_auto]" key={move.id}>
                    <p className="tabular-nums text-ink-muted">{formatThaiDateTime(move.at)}</p>
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">{move.name}</p>
                      <p className="tabular-nums text-ink">
                        {move.action} {move.from}
                        {move.from && move.to ? (
                          <>
                            {" "}
                            <ArrowRight aria-hidden="true" className="inline size-4 text-ink-subtle" />
                            <span className="sr-only">ไป</span>{" "}
                          </>
                        ) : null}
                        {move.to}
                      </p>
                      {move.lateSeat ? (
                        <form action={hh69ReturnLateCredit} className="mt-1 flex flex-wrap items-center gap-2">
                          <input name="cohortId" type="hidden" value={cohortId} />
                          <input name="seatId" type="hidden" value={move.lateSeat} />
                          <span className="font-medium text-warning">ยกเลิกช้า ไม่คืนสิทธิ์</span>
                          <ConfirmSubmitButton
                            aria-label={`คืนสิทธิ์: ${move.name}`}
                            className={buttonClass("secondary", "md")}
                            confirmLabel="คืนสิทธิ์"
                            details={<p>คาบ {move.from}</p>}
                            disabled={disabled}
                            message={`คืนสิทธิ์ 1 ครั้งให้ ${move.name} เพื่อเลือกคาบใหม่`}
                            title="คืนสิทธิ์คาบที่ยกเลิกช้า"
                            tone="primary"
                          >
                            คืนสิทธิ์
                          </ConfirmSubmitButton>
                        </form>
                      ) : null}
                    </div>
                    <p className="text-ink-muted">
                      <span className="sr-only">โดย </span>
                      {move.by}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-muted">ยังไม่มีใครย้าย</p>
            )}
          </section>
        </>
      )}
    </section>
  );
}
