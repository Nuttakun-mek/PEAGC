import { AlertTriangle, X } from "lucide-react";

import { fieldInputClass } from "@/components/ui/styles";
import type { BoardGroup, BoardPlayer, SeatMove } from "@/lib/events/pairing-board";

/** The last thing that happened on the board: moves that can be taken back (`undo`), or a warning. */
export type Notice = { text: string; undo?: SeatMove[] };

const action = "min-h-11 shrink-0 px-2 font-semibold underline underline-offset-4";

/**
 * Bar at the lower edge of the screen: who is picked up and where to, else what just happened. The
 * list of groups saves a long way of scrolling on a phone.
 */
export function EventsPairingBar({
  groups,
  hidden,
  notice,
  onClose,
  onMove,
  onUndo,
  picked,
  saving,
  seated,
}: {
  /** Groups with a free place for the picked player. */
  groups: BoardGroup[];
  /** During a drag it would lie over names at the lower edge and take the drop. */
  hidden: boolean;
  notice: Notice | null;
  onClose: () => void;
  onMove: (player: BoardPlayer, groupId: string | null) => void;
  onUndo: (moves: SeatMove[]) => void;
  picked: BoardPlayer | undefined;
  saving: boolean;
  /** The picked player has a group now. */
  seated: boolean;
}) {
  const open = !hidden && Boolean(picked || notice);
  const undo = notice?.undo;
  return (
    <div
      className={
        open
          ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-ink px-4 py-2 text-sm text-white shadow-card lg:bottom-3"
          : "sr-only"
      }
      data-board-bar
    >
      <p aria-live="polite" className="min-w-0 flex-1 basis-60 py-1">
        {picked ? <span className="font-semibold">{picked.name} · </span> : null}
        {notice && !undo ? <AlertTriangle aria-hidden="true" className="mr-1.5 inline size-4 align-text-bottom" /> : null}
        {notice?.text ?? (picked ? "แตะก๊วนที่จะไป หรือชื่อที่จะสลับด้วย" : "")}
        {undo ? (saving ? " · กำลังบันทึก..." : " · บันทึกแล้ว") : ""}
      </p>
      {open && picked && (groups.length || seated) ? (
        <form
          className="flex min-w-0 flex-1 basis-44 items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onMove(picked, String(new FormData(event.currentTarget).get("to")) || null);
          }}
        >
          <select aria-label={`ย้าย ${picked.name} ไป`} className={`${fieldInputClass("md", { margin: false })} min-w-0`} name="to">
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                ก๊วน {group.no}
                {group.teeTime ? ` · ${group.teeTime} น.` : ""}
              </option>
            ))}
            {seated ? <option value="">ไม่อยู่ก๊วนไหน</option> : null}
          </select>
          <button className={action} type="submit">
            ย้าย
          </button>
        </form>
      ) : null}
      {open && !picked && undo ? (
        <button className={action} onClick={() => onUndo(undo)} type="button">
          เลิกทำ
        </button>
      ) : null}
      {open ? (
        <button className="inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold" onClick={onClose} type="button">
          <X aria-hidden="true" className="size-4" />
          {picked ? "ยกเลิก" : "ปิด"}
        </button>
      ) : null}
    </div>
  );
}
