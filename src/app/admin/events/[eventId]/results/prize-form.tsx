"use client";

import { useState } from "react";

import { SubmitButton } from "@/components/submit-button";
import { buttonPrimary, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { useFormAnswer } from "@/components/use-form-answer";
import { type PrizeCategory, prizeCategories, prizeCategoryLabels } from "@/lib/events/prizes";
import { appIcons } from "@/lib/icons";

import { savePrize } from "./actions";

/** Adds one prize by hand; it asks only for what the chosen kind of prize needs. */
export function PrizeForm({ eventId, flights, players }: { eventId: string; flights: string[]; players: { groupNo: number | null; id: string; name: string }[] }) {
  const { banner, formRef, onSubmit } = useFormAnswer(savePrize);
  const [category, setCategory] = useState<PrizeCategory>("nearest_pin");
  const [winner, setWinner] = useState("");
  const AddIcon = appIcons.add;
  const onHole = category === "nearest_pin" || category === "longest_drive";

  return (
    <form className="grid content-start gap-3 rounded-lg border border-line p-4" onSubmit={onSubmit} ref={formRef}>
      {banner}
      <input name="eventId" type="hidden" value={eventId} />
      <h3 className="text-h3 font-semibold text-ink">เพิ่มรางวัลเอง</h3>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
        <label className="block">
          <span className={fieldLabel}>รางวัล</span>
          <select className={fieldInput} name="category" onChange={(event) => setCategory(event.target.value as PrizeCategory)} value={category}>
            {prizeCategories.map((key) => (
              <option key={key} value={key}>{prizeCategoryLabels[key]}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={fieldLabel}>อันดับ</span>
          <input className={`${fieldInput} tabular-nums`} defaultValue={1} inputMode="numeric" max={20} min={1} name="rank" type="number" />
        </label>
      </div>
      {onHole || category === "special" ? (
        <label className="block">
          <span className={fieldLabel}>{onHole ? "หลุม" : "ชื่อรางวัล"}</span>
          <input className={fieldInput} maxLength={120} name="label" placeholder={onHole ? "เช่น หลุม 7" : "เช่น Hole in one"} />
        </label>
      ) : null}
      {category === "flight_winner" ? (
        <label className="block">
          <span className={fieldLabel}>ไฟลท์หรือประเภท</span>
          <input className={fieldInput} list="prize-flights" maxLength={40} name="flight" placeholder={flights.length ? `เช่น ${flights[0]}` : "เช่น A"} />
          <datalist id="prize-flights">
            {flights.map((flight) => (
              <option key={flight} value={flight} />
            ))}
          </datalist>
        </label>
      ) : null}
      <label className="block">
        <span className={fieldLabel}>ผู้ได้รับ</span>
        <select className={fieldInput} name="registrationId" onChange={(event) => setWinner(event.target.value)} value={winner}>
          <option value="">เลือกผู้เล่น</option>
          <option value="other">คนอื่น พิมพ์ชื่อเอง</option>
          {players.map((player) => (
            <option key={player.id} value={player.id}>
              {player.name}
              {player.groupNo ? ` · ก๊วน ${player.groupNo}` : ""}
            </option>
          ))}
        </select>
      </label>
      {winner === "other" ? (
        <label className="block">
          <span className={fieldLabel}>ชื่อผู้ได้รับ</span>
          <input className={fieldInput} maxLength={160} name="guestName" />
        </label>
      ) : null}
      <label className="block">
        <span className={fieldLabel}>หมายเหตุ</span>
        <input className={fieldInput} maxLength={500} name="note" placeholder="เช่น 2.3 เมตร" />
        <span className={fieldHint}>สมาชิกที่ได้รางวัลเห็นในหน้าสมาชิก หัวข้อรางวัล</span>
      </label>
      <SubmitButton className={`${buttonPrimary} w-full sm:w-fit`}>
        <AddIcon className="size-4" aria-hidden="true" />
        เพิ่มรางวัล
      </SubmitButton>
    </form>
  );
}
