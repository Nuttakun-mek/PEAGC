"use client";

import { Star, X } from "lucide-react";
import { useActionState, useState, useSyncExternalStore } from "react";

import { type RateClassState, rateClass } from "@/app/member/lessons/learner-actions";
import { buttonClass, fieldTextarea } from "@/components/ui/styles";

const LIMIT = 300;
const starWords = ["", "ต้องปรับปรุง", "พอใช้", "ดี", "ดีมาก", "ดีเยี่ยม"];

/**
 * 1–5 stars and an optional short comment for one class the learner came to (rate_class). Once
 * sent it thanks them in place; sending again within 7 days after the class changes it.
 */
export function ClassRatingForm({ comment = "", demo = false, seatId, stars: initialStars = 0 }: { comment?: string; demo?: boolean; seatId: string; stars?: number }) {
  const [state, action, pending] = useActionState<RateClassState, FormData>(rateClass, { status: "idle" });
  const [stars, setStars] = useState(initialStars);
  const [words, setWords] = useState(comment);

  if (state.status === "done") {
    return (
      <p className="rounded-lg bg-success-bg px-3 py-2 text-sm font-medium text-success" role="status">
        ขอบคุณ ให้ {state.stars} ดาวแล้ว แก้ได้ภายใน 7 วันหลังคาบเรียน
      </p>
    );
  }

  return (
    <form action={action} className="grid gap-2">
      <input name="seat" type="hidden" value={seatId} />
      <input name="stars" type="hidden" value={stars || ""} />
      <div aria-label="จำนวนดาว" className="flex flex-wrap items-center gap-1" role="radiogroup">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            aria-checked={stars === value}
            aria-label={`${value} ดาว`}
            className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-brand-50"
            key={value}
            onClick={() => setStars(value)}
            role="radio"
            type="button"
          >
            <Star aria-hidden="true" className={`size-7 ${value <= stars ? "fill-current text-gold-500" : "text-line"}`} />
          </button>
        ))}
        <span className="ml-1 text-sm font-medium text-ink-muted">{starWords[stars] ?? ""}</span>
      </div>
      <label className="grid text-sm text-ink-muted">
        ความเห็นถึงผู้สอน (ไม่บังคับ)
        <textarea
          className={`${fieldTextarea} min-h-20`}
          maxLength={LIMIT}
          name="comment"
          onChange={(event) => setWords(event.target.value)}
          placeholder="เช่น อธิบายเข้าใจง่าย อยากฝึกพัตต์เพิ่ม"
          value={words}
        />
        <span className="mt-1 text-xs text-ink-subtle">
          {words.length}/{LIMIT} · ผู้สอนไม่เห็นชื่อของคุณ
        </span>
      </label>
      {state.status === "error" ? (
        <p className="text-sm font-medium text-danger" role="alert">
          {state.message}
        </p>
      ) : null}
      <button className={`${buttonClass("primary", "md")} w-full sm:w-fit`} disabled={demo || pending || !stars} type="submit">
        {pending ? "กำลังส่ง…" : initialStars ? "แก้คะแนน" : "ส่งคะแนน"}
      </button>
    </form>
  );
}

const hiddenKey = (seatId: string) => `peagc:rate-later:${seatId}`;
const noop = () => () => undefined;

/** Read once per render from this browser; the server always shows the prompt. */
function useHidden(seatId: string) {
  return useSyncExternalStore(
    noop,
    () => {
      try {
        return window.localStorage.getItem(hiddenKey(seatId)) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
}

/**
 * "ให้คะแนนคาบล่าสุด": a small card for the last class the learner came to and has not rated.
 * "ไว้ทีหลัง" hides it in this browser for that class.
 */
export function ClassRatingPrompt({ demo = false, label, seatId }: { demo?: boolean; label: string; seatId: string }) {
  const stored = useHidden(seatId);
  const [closed, setClosed] = useState(false);
  if (stored || closed) return null;

  function later() {
    try {
      window.localStorage.setItem(hiddenKey(seatId), "1");
    } catch {
      // private mode: hide for now only
    }
    setClosed(true);
  }

  return (
    <div aria-label="ให้คะแนนคาบเรียน" className="mb-4 rounded-lg border border-gold-500/40 bg-warning-bg/40 px-4 py-3" role="region">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-base font-semibold text-ink">
          คาบเรียนเป็นอย่างไรบ้าง
          <span className="block text-sm font-normal text-ink-muted">{label}</span>
        </p>
        <button aria-label="ไว้ทีหลัง" className={`${buttonClass("ghost", "sm")} shrink-0 whitespace-nowrap`} onClick={later} type="button">
          <X aria-hidden="true" className="size-4" />
          ไว้ทีหลัง
        </button>
      </div>
      <div className="mt-2">
        <ClassRatingForm demo={demo} seatId={seatId} />
      </div>
    </div>
  );
}
