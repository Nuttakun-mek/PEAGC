"use client";

import Link from "next/link";
import { useState } from "react";

import { type PinPerson, ScorePinForm } from "@/components/events-score-pin-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { type GroupCard, type SignState, cardStage, groupSigning } from "@/lib/scoring/group-card";
import type { Who } from "@/lib/scoring/group-sync";
import type { StatusTone } from "@/lib/status";

// The end of the round on the group's own page: hand in the full cards, then everybody signs.

const signStates: Record<SignState, { label: string; tone: StatusTone }> = {
  confirmed: { label: "การ์ดยืนยันแล้ว", tone: "success" },
  missing: { label: "ยังไม่เซ็น", tone: "warning" },
  "no-phone": { label: "เจ้าหน้าที่ยืนยันแทน", tone: "neutral" },
  "not-ready": { label: "ยังไม่ส่งการ์ด", tone: "neutral" },
  signed: { label: "เซ็นแล้ว รอคนอื่นเซ็น", tone: "info" },
};

/** "ส่งการ์ด 4 ใบ": every full card this phone may hand in, in one press. */
export function ScoreHandIn({
  cards,
  nameOf,
  onHandIn,
  unsent,
}: {
  /** The cards this phone may type. */
  cards: GroupCard[];
  nameOf: (registrationId: string) => string;
  /** Answers null when the cards are handed in, else what went wrong. */
  onHandIn: (registrationIds: string[]) => Promise<string | null>;
  /** Holes still waiting on this phone. */
  unsent: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = cards.filter((item) => cardStage(item) === "ready");
  const open = cards.filter((item) => ["empty", "playing"].includes(cardStage(item)));

  async function handIn() {
    setBusy(true);
    setError(await onHandIn(ready.map((item) => item.registrationId)));
    setBusy(false);
  }

  return (
    <div className="grid gap-2" data-score-hand-in>
      {ready.length ? (
        <button aria-busy={busy || undefined} className={`${buttonClass("primary", "lg")} w-full`} disabled={busy || unsent} onClick={handIn} type="button">
          {busy ? "กำลังส่ง..." : ready.length === 1 ? `ส่งการ์ดของ ${nameOf(ready[0].registrationId)}` : `ส่งการ์ด ${ready.length} ใบ`}
        </button>
      ) : null}
      {error ? <p className="text-sm font-medium text-danger" role="alert">{error}</p> : null}
      <p className="text-sm text-ink-muted">
        {ready.length && unsent
          ? "รอส่งหลุมที่ค้างในเครื่องนี้ก่อน"
          : open.length
            ? `ส่งการ์ดได้เมื่อครบ 18 หลุม (เก็บลูกนับว่ากรอกแล้ว) ยังขาด ${open.map((item) => nameOf(item.registrationId)).join(", ")}`
            : "ตรวจการ์ดด้านบนให้ตรงกันทั้งก๊วน แล้วกดส่ง"}
      </p>
    </div>
  );
}

/** Who signed, who is missing, and the form to sign with one's own phone digits. */
export function ScoreSigning({
  cards,
  onSign,
  people,
}: {
  cards: GroupCard[];
  /** `refusal`: what went wrong; `waiting`: cards that were not handed in yet. */
  onSign: (who: Who) => Promise<{ refusal: string | null; waiting: number }>;
  people: PinPerson[];
}) {
  const [done, setDone] = useState<string | null>(null);
  const nameOf = (registrationId: string) => people.find((person) => person.registrationId === registrationId)?.name ?? "ผู้เล่น";
  const signing = groupSigning(cards, (registrationId) => Boolean(people.find((person) => person.registrationId === registrationId)?.hasPhone));
  const signers = people.filter((person) => signing.canSign.includes(person.registrationId));
  const notHandedIn = cards.filter((item) => !item.handedIn && !item.verified);

  async function sign(who: Who) {
    const { refusal, waiting } = await onSign(who);
    if (!refusal) setDone(`${nameOf(who.registrationId)} เซ็นแล้ว${waiting ? ` ยังมีการ์ดที่ยังไม่ส่ง ${waiting} ใบ ส่งแล้วต้องเซ็นใบนั้นอีกครั้ง` : ""}`);
    return refusal;
  }

  return (
    <section aria-labelledby="sign-title" className={`${card} grid gap-3`} data-score-signing>
      <h2 className="text-h2 font-semibold text-ink outline-none" id="sign-title" tabIndex={-1}>เซ็นการ์ด</h2>
      <p className="text-base text-ink-muted">
        เลือกชื่อของตัวเองแล้วใส่เลขท้ายเบอร์โทร 4 ตัว เท่ากับยืนยันการ์ดของตัวเอง และรับรองการ์ดของคนอื่นในก๊วน
      </p>
      <ul className="divide-y divide-line">
        {cards.map((item) => {
          const state = signing.states[item.registrationId];
          return (
            <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2" data-sign-state={state} key={item.registrationId}>
              <span className="min-w-0 text-base text-ink">{nameOf(item.registrationId)}</span>
              <StatusBadge tone={signStates[state].tone}>{signStates[state].label}</StatusBadge>
            </li>
          );
        })}
      </ul>
      {signing.needsStaff.length ? (
        <p className="text-sm text-ink">
          การ์ดของ {signing.needsStaff.map(nameOf).join(", ")} ต้องให้เจ้าหน้าที่สกอร์ยืนยันแทน เพราะไม่มีเบอร์โทรในระบบให้ตรวจ
        </p>
      ) : null}
      {notHandedIn.length && signers.length ? (
        <p className="text-sm text-ink-muted">รอส่งการ์ดให้ครบทุกคนก่อน จะได้เซ็นครั้งเดียว</p>
      ) : null}
      <p aria-live="polite" className="text-sm font-medium text-success empty:hidden">{done}</p>
      {signers.length ? (
        // Starts afresh once somebody signed: the phone goes to the next person.
        <ScorePinForm key={signers.map((person) => person.registrationId).join()} onSubmit={sign} people={signers} submitLabel="เซ็นชื่อ" />
      ) : null}
    </section>
  );
}

/** Every card is final: nothing left to do here. */
export function ScoreAllConfirmed({ boardHref }: { boardHref: string | null }) {
  return (
    <section className="rounded-xl border border-success/20 bg-success-bg p-4 sm:p-5" data-score-done>
      <h2 className="text-h2 font-semibold text-success">การ์ดของทั้งก๊วนยืนยันครบแล้ว</h2>
      <p className="mt-1 text-base text-ink">สกอร์นับเป็นผลการแข่งแล้ว ไม่ต้องทำอะไรต่อ</p>
      {boardHref ? (
        <Link className={`${buttonClass("primary", "lg")} mt-3`} href={boardHref}>ดูตารางคะแนนสด</Link>
      ) : (
        <p className="mt-1 text-sm text-ink-muted">ผู้จัดปิดผลสดไว้ รอลุ้นตอนประกาศผล</p>
      )}
    </section>
  );
}
