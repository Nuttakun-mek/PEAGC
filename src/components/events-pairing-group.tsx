import { CheckCircle2, GripVertical } from "lucide-react";
import { memo } from "react";

import { formatThaiTime } from "@/lib/display";
import { type BoardGroup, type BoardPlayer, averageHandicap, divisionMix } from "@/lib/events/pairing-board";
import { appIcons } from "@/lib/icons";
import { formatHandicap } from "@/lib/scoring/handicap";

// What stands on the group board. Nothing here handles a press or a drag: the board listens once for
// all of it and finds the name or group by `data-player` and `data-place`.

/** A name can be picked up, lie under the dragged one, be ready to change places, or just be there. */
export type ChipLook = "idle" | "over" | "picked" | "target";

const chipLooks: Record<ChipLook, string> = {
  idle: "border-line bg-white hover:border-brand-600",
  over: "border-brand-600 bg-brand-50",
  picked: "border-brand-600 bg-brand-50 ring-2 ring-brand-600",
  target: "border-dashed border-brand-600/60 bg-white hover:bg-brand-50",
};

/** One player. Memoised: with 100 names on the board only those that change are drawn again. */
export const PlayerChip = memo(function PlayerChip({ canEdit, faded, look, player }: { canEdit: boolean; faded: boolean; look: ChipLook; player: BoardPlayer }) {
  const button = { "aria-pressed": look === "picked", draggable: true, role: "button", tabIndex: 0 };
  return (
    <div
      className={`flex min-h-12 select-none items-center gap-1.5 rounded-lg border px-2 py-1.5 transition ${canEdit ? `cursor-grab active:cursor-grabbing ${chipLooks[look]}` : "border-line bg-white"} ${faded ? "opacity-40" : ""}`}
      data-player={player.id}
      {...(canEdit ? button : {})}
    >
      {canEdit ? <GripVertical aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" /> : null}
      <span className="min-w-0">
        <span className="block break-words text-sm font-medium leading-5 text-ink">
          {player.name}
          {player.checkedIn ? <CheckCircle2 aria-label="เช็กอินแล้ว" className="ml-1 inline size-4 align-text-bottom text-success" role="img" /> : null}
        </span>
        <span className="block text-xs text-ink-subtle">
          แต้มต่อ <span className="tabular-nums">{formatHandicap(player.handicap)}</span>
          {[player.division, player.tee].map((text) => (text ? ` · ${text}` : "")).join("")}
          {player.unpaid ? <span className="text-warning"> · {player.unpaid}</span> : null}
        </span>
      </span>
    </div>
  );
});

/** One group: number, time, hole, who plays (`children`) and the places that are left. */
export function GroupCard({
  canEdit,
  canTake,
  children,
  divisions,
  group,
  onEdit,
  over,
  players,
}: {
  canEdit: boolean;
  /** Somebody of another place is picked up, so this group could take them. */
  canTake: boolean;
  children: React.ReactNode;
  divisions: string[];
  group: BoardGroup;
  onEdit: () => void;
  over: boolean;
  players: BoardPlayer[];
}) {
  const free = group.capacity - players.length;
  const average = averageHandicap(players);
  const mix = divisions.length ? divisionMix(players, divisions).map(({ count, name }) => `${name || "ไม่ระบุประเภท"} ${count}`) : [];
  return (
    <section
      aria-label={`ก๊วน ${group.no}`}
      className={`min-w-0 scroll-mt-20 rounded-xl border p-2 shadow-card transition ${over ? "border-brand-600 bg-brand-50" : "border-line bg-white"}`}
      data-group-no={group.no}
      data-place={group.id}
      id={`group-${group.id}`}
    >
      <div className="flex items-start justify-between gap-2 pl-1">
        <div className="min-w-0 py-1">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-ink">
            ก๊วน {group.no}
            <span className="text-sm font-medium tabular-nums text-ink-muted">
              {formatThaiTime(group.teeTime, "ยังไม่กำหนดเวลา")} · หลุม {group.startHole}
            </span>
          </h3>
          <p className="text-sm tabular-nums text-ink-muted">
            {[`${players.length}/${group.capacity} คน`, ...mix, average === null ? null : `แต้มต่อเฉลี่ย ${formatHandicap(average)}`, group.flight ? `ไฟลท์ ${group.flight}` : null].filter(Boolean).join(" · ")}
          </p>
          {group.note ? <p className="break-words text-sm text-ink">{group.note}</p> : null}
        </div>
        {canEdit ? (
          <button
            aria-label={`แก้ไขก๊วน ${group.no}`}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-brand-50 hover:text-brand-600 sm:size-9"
            onClick={(event) => {
              event.stopPropagation(); // a press on the card itself puts the picked player here
              onEdit();
            }}
            title="แก้เวลา หลุม จำนวนคน"
            type="button"
          >
            <appIcons.edit aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
      <ul className="mt-1 grid gap-1.5">
        {children}
        {free > 0 ? (
          <li>
            <button
              className={`flex min-h-12 w-full items-center justify-center rounded-lg border border-dashed px-2 text-sm transition ${canTake ? "border-brand-600/60 text-brand-600 hover:bg-brand-50" : "border-line text-ink-subtle"}`}
              disabled={!canTake}
              type="button"
            >
              {canTake ? "ย้ายมาก๊วนนี้" : `ว่าง ${free} ที่`}
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
