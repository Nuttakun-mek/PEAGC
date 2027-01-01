"use client";

import { useRouter } from "next/navigation";
import { type DragEvent, type KeyboardEvent, type MouseEvent, useEffect, useOptimistic, useRef, useState, useTransition } from "react";

import { addGroup, movePlayers } from "@/app/admin/events/[eventId]/pairing/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { EventsPairingBar, type Notice } from "@/components/events-pairing-bar";
import { EventsPairingDraw } from "@/components/events-pairing-draw";
import { EventsPairingEdit } from "@/components/events-pairing-edit";
import { type ChipLook, GroupCard, PlayerChip } from "@/components/events-pairing-group";
import { EventsPairingPublish } from "@/components/events-pairing-publish";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, card, fieldInputClass } from "@/components/ui/styles";
import type { FlightRange } from "@/lib/events/flights";
import { type BoardGroup, type BoardPlayer, type MoveAnswer, type SeatMove, type Seats, matchesPlayer, movePlayer, seatsOf, swapPlayers, undoMoves, withMoves } from "@/lib/events/pairing-board";
import { planFill } from "@/lib/events/pairing-draw";
import { appIcons } from "@/lib/icons";

export type PairingEvent = {
  divisions: string[];
  /** People enter on the form, so staff find them on the entries page. */
  entryForm: boolean;
  id: string;
  /** Its public pages are open: not a draft, not cancelled, not archived. */
  isPublic: boolean;
  name: string;
  publishedAt: string | null;
  teeOffTime: string | null;
  waitingReview: number;
};

type Board = { groups: BoardGroup[]; loadId: string; players: BoardPlayer[]; ranges: FlightRange[] };

/** Where everybody was after the last saved move: the Back button shows a page as it was first read. */
const savedSeats = new Map<string, Seats>();
const latestSeats = (board: Board) => savedSeats.get(board.loadId) ?? seatsOf(board.players);

/** The name and the group (the tray = "") an event happened on. */
function under(target: EventTarget) {
  const element = target as Element;
  return { place: element.closest<HTMLElement>("[data-place]")?.dataset.place, playerId: element.closest<HTMLElement>("[data-player]")?.dataset.player };
}

/** While a name is dragged near the top or bottom of the screen, the page moves along. */
function useEdgeScroll(dragging: boolean) {
  useEffect(() => {
    if (!dragging) return;
    let speed = 0;
    let frame = requestAnimationFrame(function step() {
      if (speed) window.scrollBy(0, speed);
      frame = requestAnimationFrame(step);
    });
    const onDragOver = ({ clientY }: globalThis.DragEvent) => {
      const edge = 96;
      const past = Math.max(0, clientY - (window.innerHeight - edge)) - Math.max(0, edge - clientY);
      speed = past / 6;
    };
    document.addEventListener("dragover", onDragOver);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("dragover", onDragOver);
    };
  }, [dragging]);
}

/**
 * จัดก๊วนแบบลากวาง: drag a name onto a group to move, onto another name to change places, back to
 * the tray to take out. On a touch screen (and with the keyboard) tap the name, then the group or the
 * other name. Every move shows at once and is saved by itself; "เลิกทำ" takes the last one back.
 */
export function EventsPairingBoard({ board, canEdit, event }: { board: Board; canEdit: boolean; event: PairingEvent }) {
  const { groups, players } = board;
  const router = useRouter();
  const boardRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  const [saving, startTransition] = useTransition();
  const [loadId, setLoadId] = useState(board.loadId);
  const [saved, setSaved] = useState(() => latestSeats(board));
  const [seats, showMoves] = useOptimistic(saved, withMoves);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  /** Name, group or tray ("") under the dragged name. */
  const [over, setOver] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  // The page was read again: a form on it was saved, or somebody else had moved a player.
  if (loadId !== board.loadId) {
    setLoadId(board.loadId);
    setSaved(latestSeats(board));
    setPickedId(null);
    setEditingId(null);
    setNotice(notice?.undo ? null : notice);
  }

  useEffect(() => {
    savedSeats.set(loadId, saved);
  }, [loadId, saved]);

  function focusChip(playerId: string) {
    boardRef.current?.querySelector<HTMLElement>(`[data-player="${playerId}"]`)?.focus({ preventScroll: true });
  }

  // A moved name is drawn anew in its other group: the keyboard goes on from there.
  useEffect(() => {
    if (focusNext.current) focusChip(focusNext.current);
    focusNext.current = null;
  }, [seats]);

  useEffect(() => {
    if (!pickedId) return;
    const onKey = (key: globalThis.KeyboardEvent) => {
      if (key.key === "Escape") setPickedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickedId]);

  useEdgeScroll(dragging);

  const picked = players.find((player) => player.id === pickedId);
  const seated = (groupId: string | null) => players.filter((player) => seats[player.id] === groupId);
  const tray = seated(null);
  const openGroups = groups.filter((group) => seated(group.id).length < group.capacity);
  const editing = groups.find((group) => group.id === editingId) ?? null;
  // While somebody is picked, every group stays in sight: one of them is where they go.
  const search = !picked || dragging ? query.trim() : "";
  const found = (player: BoardPlayer) => matchesPlayer(player.name, search);
  const shownGroups = search ? groups.filter((group) => seated(group.id).some(found)) : groups;

  function pick(playerId: string | null) {
    setPickedId(playerId);
    setNotice(null);
  }

  function save(moves: SeatMove[], text: string) {
    focusNext.current = moves[0].playerId;
    setPickedId(null);
    setNotice({ text, undo: moves });
    startTransition(async () => {
      showMoves(moves);
      const answer = await movePlayers(event.id, moves).catch(() => null);
      startTransition(() => {
        if (answer?.status === "saved") {
          setSaved((places) => withMoves(places, moves));
          return;
        }
        // Whoever was moved is back in place; the newest board follows, unless there is no signal.
        setPickedId(null);
        setNotice({ text: problemText(answer) });
        if (answer) router.refresh();
      });
    });
  }

  function problemText(answer: Exclude<MoveAnswer, { status: "saved" }> | null) {
    switch (answer?.status) {
      case "moved":
        return `${players.find((player) => player.id === answer.playerId)?.name} ถูกย้าย${answer.groupNo ? `ไปก๊วน ${answer.groupNo} ` : "ออกจากก๊วน"}แล้วโดยเจ้าหน้าที่อีกคน หน้านี้แสดงผังล่าสุด`;
      case "full":
        return `ก๊วน ${answer.groupNo} เต็มแล้ว หน้านี้แสดงผังล่าสุด`;
      case "gone":
        return "ผู้เล่นหรือก๊วนนี้ไม่อยู่ในกิจกรรมแล้ว หน้านี้แสดงผังล่าสุด";
      case "forbidden":
        return "บัญชีนี้ไม่มีสิทธิ์จัดก๊วน";
      case "signed-out":
        return "ออกจากระบบแล้ว เข้าสู่ระบบใหม่ก่อนจัดต่อ";
      default:
        return "บันทึกไม่สำเร็จ ผู้เล่นกลับไปอยู่ที่เดิม ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง";
    }
  }

  function moveTo(player: BoardPlayer, to: string | null) {
    const moves = movePlayer(groups, seats, player.id, to);
    const group = groups.find((item) => item.id === to);
    if (moves === "full") setNotice({ text: `ก๊วน ${group?.no} เต็มแล้ว เลือกชื่อคนที่จะสลับด้วยแทน` });
    else if (moves.length) save(moves, group ? `ย้าย ${player.name} ไปก๊วน ${group.no}` : `เอา ${player.name} ออกจากก๊วน`);
  }

  function swap(player: BoardPlayer, otherId: string) {
    save(swapPlayers(seats, player.id, otherId), `สลับ ${player.name} กับ ${players.find((other) => other.id === otherId)?.name}`);
  }

  function fill() {
    const moves = planFill(players, groups, seats);
    const left = tray.length - moves.length;
    if (moves.length) save(moves, `เติม ${moves.length} คนลงที่ว่าง${left ? ` เหลือ ${left} คน เพิ่มก๊วนก่อน` : ""}`);
    else setNotice({ text: "ที่ว่างที่เหลือไม่ตรงกับประเภทของคนที่เหลือ เพิ่มก๊วนก่อน หรือลากลงเอง" });
  }

  function takeEverybodyOut() {
    const moves = players.filter((player) => seats[player.id]).map((player) => ({ from: seats[player.id], playerId: player.id, to: null }));
    save(moves, "นำทุกคนออกจากก๊วน");
  }

  function tap(target: EventTarget) {
    const { place, playerId } = under(target);
    if (playerId && picked && seats[picked.id] !== seats[playerId]) swap(picked, playerId);
    else if (playerId) pick(playerId === pickedId ? null : playerId);
    else if (picked && place !== undefined) moveTo(picked, place || null);
  }

  /** What a drop here does: on a name in a group = change places, on a group or the tray = go there. */
  function dropTarget(target: EventTarget) {
    const { place, playerId } = under(target);
    if (!picked || place === undefined || place === (seats[picked.id] ?? "")) return null;
    return (place && playerId) || place;
  }

  function endDrag() {
    setDragging(false);
    setOver(null);
    setPickedId(null);
  }

  const handlers = canEdit && {
    onClick: (press: MouseEvent) => tap(press.target),
    onDragEnd: endDrag,
    onDragLeave: (drag: DragEvent) => {
      if (!drag.currentTarget.contains(drag.relatedTarget as Node | null)) setOver(null);
    },
    onDragOver: (drag: DragEvent) => {
      const target = dropTarget(drag.target);
      if (target !== null) drag.preventDefault(); // = a drop is welcome here
      setOver(target);
    },
    onDragStart: (drag: DragEvent) => {
      const { playerId } = under(drag.target);
      if (!playerId) return;
      drag.dataTransfer.effectAllowed = "move";
      drag.dataTransfer.setData("text/plain", playerId);
      pick(playerId);
      setDragging(true);
    },
    onDrop: (drag: DragEvent) => {
      const target = dropTarget(drag.target);
      // The dragged name leaves its old group now, so its own "dragend" may never arrive here.
      endDrag();
      if (!picked || target === null) return;
      drag.preventDefault();
      if (Object.hasOwn(seats, target)) swap(picked, target);
      else moveTo(picked, target || null);
    },
    onKeyDown: (press: KeyboardEvent) => {
      if ((press.key !== "Enter" && press.key !== " ") || !under(press.target).playerId) return;
      press.preventDefault();
      tap(press.target);
    },
  };

  const chip = (player: BoardPlayer) => {
    const look: ChipLook = player.id === pickedId ? "picked" : player.id === over ? "over" : picked && seats[player.id] !== seats[picked.id] ? "target" : "idle";
    return (
      <li key={player.id}>
        <PlayerChip canEdit={canEdit} faded={!found(player)} look={look} player={player} />
      </li>
    );
  };

  return (
    <div className="mt-6 grid gap-4">
      <EventsPairingPublish canEdit={canEdit} event={event} groups={groups} players={players} seats={seats} />
      {canEdit ? <EventsPairingDraw event={event} groups={groups} players={players} ranges={board.ranges} /> : null}

      <section aria-labelledby="board-title" className="min-w-0 scroll-mt-20 pt-2" id="board">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink" id="board-title">
            <appIcons.pairing aria-hidden="true" className="size-5 text-ink-subtle" />
            ผังก๊วน
          </h2>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {players.length > 12 ? (
              <input
                aria-label="หาชื่อในผังก๊วน"
                className={`${fieldInputClass("md", { margin: false })} min-w-0 flex-1 sm:max-w-56`}
                onChange={(change) => setQuery(change.target.value)}
                placeholder="หาชื่อ"
                type="search"
                value={query}
              />
            ) : null}
            {canEdit ? (
              <form action={addGroup}>
                <input name="eventId" type="hidden" value={event.id} />
                <SubmitButton className={buttonClass("secondary")} pendingText="กำลังเพิ่ม...">
                  <appIcons.add aria-hidden="true" className="size-4" />
                  เพิ่มก๊วน
                </SubmitButton>
              </form>
            ) : null}
          </div>
        </div>
        {canEdit && groups.length ? <p className="mt-1 text-sm text-ink-muted">ลากชื่อไปวางในก๊วน หรือบนชื่อคนอื่นเพื่อสลับ บนมือถือแตะชื่อ แล้วแตะก๊วนหรือชื่อที่จะสลับ</p> : null}

        <div className="mt-3 grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]" ref={boardRef} {...handlers}>
          <section
            aria-labelledby="tray-title"
            className={`rounded-xl border p-3 transition lg:sticky lg:top-20 lg:max-h-[calc(100dvh-10rem)] lg:overflow-y-auto ${over === "" ? "border-brand-600 bg-brand-50" : "border-line bg-canvas"}`}
            data-place=""
          >
            <h3 className="text-base font-semibold tabular-nums text-ink" id="tray-title">
              ยังไม่มีก๊วน ({tray.length})
            </h3>
            {tray.length ? (
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">{tray.filter(found).map(chip)}</ul>
            ) : (
              <p className="mt-1 text-sm text-ink-muted">{players.length ? "ทุกคนมีก๊วนแล้ว" : "ชื่อจะขึ้นที่นี่เมื่อมีคนสมัครและผ่านการตรวจสิทธิ์"}</p>
            )}
            {picked && seats[picked.id] && !dragging ? (
              <button className="mt-2 flex min-h-12 w-full items-center justify-center rounded-lg border border-dashed border-brand-600/60 bg-white px-2 text-sm text-brand-600 transition hover:bg-brand-50" type="button">
                เอาออกจากก๊วน ไว้ที่นี่
              </button>
            ) : canEdit && groups.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {tray.length && openGroups.length ? (
                  <button className={buttonClass("secondary", "sm")} onClick={fill} type="button">
                    เติมลงที่ว่างให้
                  </button>
                ) : null}
                {tray.length < players.length ? (
                  <form action={takeEverybodyOut}>
                    <ConfirmSubmitButton
                      className={buttonClass("ghost", "sm")}
                      confirmLabel="นำทุกคนออก"
                      message={`ผู้เล่น ${players.length - tray.length} คนกลับมาอยู่ที่นี่ ก๊วนและเวลายังอยู่${event.publishedAt ? " ประกาศไปแล้ว ผู้เล่นจะไม่เห็นก๊วนของตนทันที" : ""}`}
                      title="นำทุกคนออกจากก๊วน?"
                    >
                      นำทุกคนออกจากก๊วน
                    </ConfirmSubmitButton>
                  </form>
                ) : null}
              </div>
            ) : null}
          </section>

          {shownGroups.length ? (
            <div className="grid items-start gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {shownGroups.map((group) => (
                <GroupCard
                  canEdit={canEdit}
                  canTake={picked !== undefined && seats[picked.id] !== group.id}
                  divisions={event.divisions}
                  group={group}
                  key={group.id}
                  onEdit={() => setEditingId(group.id)}
                  over={over === group.id}
                  players={seated(group.id)}
                >
                  {seated(group.id).map(chip)}
                </GroupCard>
              ))}
            </div>
          ) : (
            <p className={`${card} text-center text-sm text-ink-muted`}>
              {search ? `ไม่มีก๊วนที่มีชื่อ “${search}”` : canEdit ? "ยังไม่มีก๊วน เลือกวิธีจัดในช่อง “จัดให้อัตโนมัติ” ด้านบน หรือกด “เพิ่มก๊วน” ทีละก๊วน" : "ยังไม่มีก๊วน"}
            </p>
          )}
        </div>

        <EventsPairingBar
          groups={picked ? openGroups.filter((group) => group.id !== seats[picked.id]) : []}
          hidden={dragging}
          notice={notice}
          onClose={() => {
            if (picked) focusChip(picked.id);
            pick(null);
          }}
          onMove={moveTo}
          onUndo={(moves) => save(undoMoves(moves), "เลิกทำแล้ว")}
          picked={picked}
          saving={saving}
          seated={picked !== undefined && seats[picked.id] !== null}
        />
      </section>

      <EventsPairingEdit eventId={event.id} group={editing} onClose={() => setEditingId(null)} seated={editing ? seated(editing.id).length : 0} />
    </div>
  );
}
