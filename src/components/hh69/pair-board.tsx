"use client";

import { ArrowRight, ArrowLeftRight, GripVertical, X } from "lucide-react";
import Link from "next/link";
import { type DragEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { hh69MoveBooking } from "@/app/admin/enroll/actions";
import { SubmitButton } from "@/components/submit-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { type BoardGroup, type BoardLearner, boardMove, type PairBoard } from "@/lib/hh69/pair-board";

type Placed = { group: BoardGroup; learner: BoardLearner };
type Target = { group: BoardGroup; learner: BoardLearner | null };

/**
 * กระดานจัดคู่: drag a name onto another name to swap the two, or onto an empty place to move. On a
 * touch screen (and with the keyboard) tap the first name, then the second. Nothing is saved before
 * the confirm window, which says who goes where and from which class.
 */
export function Hh69PairBoard({ board, disabled, memberHrefSuffix, returnTo }: { board: PairBoard; disabled: boolean; memberHrefSuffix: string; returnTo: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // The bar below is for tapping. During a drag it would slide over names at the screen's lower edge and take the drop.
  const [dragging, setDragging] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const submitted = useRef(false);

  // The answer to a save is a new board (or the same one with a message): the window has done its job.
  useEffect(() => {
    if (!submitted.current) return;
    submitted.current = false;
    dialogRef.current?.close();
  }, [board]);

  const groups = useMemo(() => board.rows.flatMap((row) => row.cells.flat()), [board]);
  const find = (id: string | null): Placed | null => {
    for (const group of groups) {
      const learner = group.learners.find((item) => item.id === id);
      if (learner) return { group, learner };
    }
    return null;
  };
  // Looked up every time: after a save the same person sits in another group.
  const picked = find(pickedId);
  // With one instructor and one place for everyone, repeating them in 15 cells only hides the names.
  const showCoach = new Set(groups.map((group) => `${group.coach}|${group.place}`)).size > 1;

  useEffect(() => {
    if (!pickedId) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !dialogRef.current?.open) setPickedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickedId]);

  function ask(group: BoardGroup, learner: BoardLearner | null) {
    setOverId(null);
    if (!picked || group.id === picked.group.id) return;
    setTarget({ group, learner });
    dialogRef.current?.showModal();
  }

  function tap(group: BoardGroup, learner: BoardLearner) {
    setDragging(false);
    if (picked && picked.group.id !== group.id) ask(group, learner);
    else setPickedId(picked?.learner.id === learner.id ? null : learner.id);
  }

  /** Drop handling shared by a name and an empty place. */
  const dropProps = (group: BoardGroup, learner: BoardLearner | null, key: string) =>
    picked && picked.group.id !== group.id
      ? {
          onDragLeave: () => setOverId((id) => (id === key ? null : id)),
          onDragOver: (event: DragEvent) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setOverId(key);
          },
          onDrop: (event: DragEvent) => {
            event.preventDefault();
            ask(group, learner);
          },
        }
      : {};

  const moves =
    picked && target
      ? [boardMove(picked.learner, picked.group, target.group), ...(target.learner ? [boardMove(target.learner, target.group, picked.group)] : [])]
      : [];

  function renderLearner(group: BoardGroup, learner: BoardLearner) {
    const isPicked = picked?.learner.id === learner.id;
    const canTake = Boolean(picked) && picked?.group.id !== group.id;
    const look = isPicked
      ? "border-brand-600 bg-brand-50 ring-2 ring-brand-600"
      : overId === learner.id
        ? "border-brand-600 bg-brand-50"
        : canTake
          ? "border-dashed border-brand-600/60 bg-white hover:bg-brand-50"
          : "border-line bg-white hover:border-brand-600";
    return (
      <li key={learner.id}>
        <div
          aria-pressed={isPicked}
          className={`flex min-h-12 cursor-grab select-none items-center gap-1.5 rounded-lg border px-2 py-1.5 transition active:cursor-grabbing ${look}`}
          data-learner={learner.id}
          draggable
          onClick={() => tap(group, learner)}
          onDragEnd={() => {
            setDragging(false);
            setOverId(null);
            // Dropped outside the board: nothing stays picked up. After a drop the window is open.
            if (!dialogRef.current?.open) setPickedId(null);
          }}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", learner.name);
            setPickedId(learner.id);
            setDragging(true);
          }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            tap(group, learner);
          }}
          role="button"
          tabIndex={0}
          {...dropProps(group, learner, learner.id)}
        >
          <GripVertical aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
          <span className="min-w-0">
            <span className="block break-words text-sm font-medium leading-5 text-ink">{learner.name}</span>
            {learner.state ? (
              <StatusBadge className="mt-0.5" tone={learner.state.tone}>
                {learner.state.label}
              </StatusBadge>
            ) : null}
          </span>
        </div>
      </li>
    );
  }

  function renderGroup(group: BoardGroup) {
    const free = Math.max(0, group.capacity - group.learners.length);
    const canTake = Boolean(picked) && picked?.group.id !== group.id;
    return (
      <section aria-label={`กลุ่ม ${group.days} ${group.time} เริ่ม ${group.first}`} className="min-w-0 rounded-xl bg-canvas p-2" id={`board-${group.id}`} key={group.id}>
        <p className="flex flex-wrap items-center gap-x-2 px-1 pb-1.5 text-sm text-ink-muted empty:hidden">
          <span className="font-semibold tabular-nums text-ink md:sr-only">{group.time} น.</span>
          {group.closed ? <span className="text-xs">ปิดรับสมัคร</span> : null}
          {showCoach ? <span className="min-w-0 text-xs">{[group.coach, group.place].filter(Boolean).join(" · ")}</span> : null}
        </p>
        <ul className="grid gap-1.5">
          {group.learners.map((learner) => renderLearner(group, learner))}
          {free ? (
            <li>
              <button
                className={`flex min-h-12 w-full items-center justify-center rounded-lg border border-dashed px-2 text-sm transition ${
                  overId === group.id ? "border-brand-600 bg-brand-50 text-brand-600" : canTake ? "border-brand-600/60 text-brand-600 hover:bg-brand-50" : "border-line text-ink-subtle"
                }`}
                disabled={!canTake}
                onClick={() => ask(group, null)}
                type="button"
                {...dropProps(group, null, group.id)}
              >
                {canTake ? "ย้ายมาที่ว่างนี้" : `ว่าง ${free} ที่`}
              </button>
            </li>
          ) : null}
        </ul>
      </section>
    );
  }

  return (
    <div className="p-3 sm:p-4">
      <div className="md:overflow-x-auto">
        <div className="hidden gap-2 pb-2 md:grid" style={{ gridTemplateColumns: `7rem repeat(${board.columns.length}, minmax(11rem, 1fr))` }}>
          <span className="text-sm text-ink-muted">รุ่นที่เริ่ม</span>
          {board.columns.map((time) => (
            <span className="px-3 text-sm font-semibold tabular-nums text-ink" key={time}>
              {time} น.
            </span>
          ))}
        </div>
        <div className="grid gap-5 md:gap-2">
          {board.rows.map((row) => (
            <div className="grid gap-2 md:[grid-template-columns:var(--board)]" key={row.key} style={{ "--board": `7rem repeat(${board.columns.length}, minmax(11rem, 1fr))` } as React.CSSProperties}>
              <h3 className="flex items-baseline gap-2 text-ink md:block md:pt-2.5">
                <span className="block text-base font-semibold">{row.days}</span>
                <span className="block text-sm tabular-nums text-ink-muted">เริ่ม {row.first}</span>
              </h3>
              {row.cells.map((cell, index) => (
                <div className={`grid content-start gap-2 ${cell.length ? "" : "hidden md:block"}`} key={board.columns[index]}>
                  {cell.map(renderGroup)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div aria-live="polite" className={picked && !dragging ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-3 lg:bottom-3" : "sr-only"}>
        {picked && !dragging ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-ink px-4 py-2 text-sm text-white shadow-card" data-board-picked>
            <p className="min-w-0 flex-1 py-1">
              <span className="font-semibold">{picked.learner.name}</span> · แตะชื่อที่จะสลับด้วย หรือที่ว่าง
            </p>
            {picked.learner.memberId ? (
              <Link className="inline-flex min-h-11 items-center underline underline-offset-4" href={`/admin/members/${picked.learner.memberId}${memberHrefSuffix}`}>
                ข้อมูลสมาชิก
              </Link>
            ) : null}
            <button className="inline-flex min-h-11 items-center gap-1 font-semibold" onClick={() => setPickedId(null)} type="button">
              <X aria-hidden="true" className="size-4" />
              ยกเลิก
            </button>
          </div>
        ) : null}
      </div>

      <dialog
        aria-labelledby="pair-board-confirm"
        className="confirm-dialog"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        onClose={() => {
          setTarget(null);
          setPickedId(null);
        }}
        ref={dialogRef}
      >
        <form
          action={hh69MoveBooking}
          onSubmit={() => {
            submitted.current = true;
          }}
        >
          <input name="bookingId" type="hidden" value={picked?.learner.id ?? ""} />
          <input name="target" type="hidden" value={target ? (target.learner ? `swap:${target.learner.id}` : `round:${target.group.id}`) : ""} />
          <input name="returnTo" type="hidden" value={returnTo} />
          <p className="border-b border-line px-5 py-4 text-base font-semibold text-ink" id="pair-board-confirm">
            {target?.learner ? "สลับสองคนนี้?" : "ย้ายไปกลุ่มนี้?"}
          </p>
          <div className="grid gap-3 px-5 py-4 text-sm">
            {moves.map((move) => (
              <div className="rounded-lg border border-line p-3" key={move.name + move.to}>
                <p className="font-semibold text-ink">{move.name}</p>
                <p className="mt-1 text-ink-muted">{move.from}</p>
                <p className="flex items-start gap-1.5 font-medium text-ink">
                  <ArrowRight aria-label="ย้ายไป" className="mt-0.5 size-4 shrink-0 text-brand-600" role="img" />
                  {move.to}
                </p>
                <p className="mt-1 text-ink">{move.start}</p>
                {move.warning ? <p className="mt-1 text-warning">{move.warning}</p> : null}
              </div>
            ))}
            <p className="text-ink-muted">เปลี่ยนถาวรเฉพาะคาบที่ยังไม่ถึง คาบที่เรียนไปแล้วและการเช็กชื่อยังอยู่ครบ ระบบแจ้งเตือนสมาชิกในทั้งสองกลุ่มให้</p>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-line bg-canvas px-5 py-3 sm:flex-row sm:justify-end">
            <button className={buttonClass("secondary", "md")} onClick={() => dialogRef.current?.close()} type="button">
              ยกเลิก
            </button>
            <SubmitButton className={buttonClass("primary", "md")} disabled={disabled || !target} pendingText="กำลังบันทึก...">
              <ArrowLeftRight aria-hidden="true" className="size-4" />
              {target?.learner ? "ยืนยันสลับ" : "ยืนยันย้าย"}
            </SubmitButton>
          </div>
        </form>
      </dialog>
    </div>
  );
}
