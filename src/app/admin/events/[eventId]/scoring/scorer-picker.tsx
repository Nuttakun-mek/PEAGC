"use client";

import { useOptimistic, useState, useTransition } from "react";

import { fieldInput, fieldLabel } from "@/components/ui/styles";

import { setGroupScorer } from "./actions";

/** Who keeps score for one group; saved as soon as a name is picked. */
export function ScorerPicker({
  eventId,
  group,
  players,
}: {
  eventId: string;
  group: { id: string; no: number; scorer: string | null };
  players: { id: string; name: string }[];
}) {
  const [shown, show] = useOptimistic(group.scorer ?? "");
  const [saving, startSaving] = useTransition();
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);

  function pick(id: string) {
    startSaving(async () => {
      show(id);
      const ok = await setGroupScorer(eventId, group.id, id || null).catch(() => false);
      setAnswer(ok ? { ok, text: "บันทึกแล้ว" } : { ok, text: "บันทึกไม่สำเร็จ เลือกใหม่อีกครั้ง" });
    });
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label className={fieldLabel} htmlFor={`scorer-${group.no}`}>ผู้จดสกอร์<span className="sr-only"> ก๊วน {group.no}</span></label>
        <span aria-live="polite" className={`text-sm ${answer?.ok === false ? "font-medium text-danger" : "text-ink-muted"}`}>
          {saving ? "กำลังบันทึก..." : answer?.text}
        </span>
      </div>
      <select aria-busy={saving || undefined} className={fieldInput} id={`scorer-${group.no}`} onChange={(event) => pick(event.target.value)} value={shown}>
        <option value="">ยังไม่ระบุ ทุกคนในก๊วนลงได้</option>
        {players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
      </select>
    </div>
  );
}
