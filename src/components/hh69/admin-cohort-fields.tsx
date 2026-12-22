"use client";

import { Link2, Minus, Plus, Repeat } from "lucide-react";
import { useState } from "react";

import { Hh69Required } from "@/components/hh69/admin-ui";
import { fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { HH69_SLUG_MAX, HH69_SLUG_MIN, HH69_SLUG_PATTERN, hh69NormalizeSlug, hh69PublicUrl, hh69SlugProblem } from "@/lib/hh69/admin";
import { HH69_MAX_SESSION_COUNT } from "@/lib/hh69/series";
import { HH69_PATH } from "@/lib/hh69/types";

/** ชื่อลิงก์: the cohort's own sign-up link (/enroll/<slug>), shown in full while typing. */
export function Hh69SlugField({ defaultValue, disabled, origin }: { defaultValue: string; disabled: boolean; origin: string }) {
  const [value, setValue] = useState(defaultValue);
  const slug = hh69NormalizeSlug(value);
  const problem = value ? hh69SlugProblem(slug) : null;
  const host = origin.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <label className="block min-w-0">
      <span className={fieldLabel}>
        ชื่อลิงก์สมัคร
        <Hh69Required />
      </span>
      <span className="mt-1.5 flex min-w-0 overflow-hidden rounded-lg border border-line bg-white transition focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-600/10">
        <span className="hidden shrink-0 items-center border-r border-line bg-canvas px-3 text-sm text-ink-subtle sm:flex">
          {host}
          {HH69_PATH}/
        </span>
        <input
          autoCapitalize="none"
          autoComplete="off"
          className="h-11 min-w-0 flex-1 px-3 text-ink outline-none"
          disabled={disabled}
          maxLength={HH69_SLUG_MAX}
          minLength={HH69_SLUG_MIN}
          name="slug"
          onBlur={() => setValue(slug)}
          onChange={(event) => setValue(event.target.value)}
          pattern={HH69_SLUG_PATTERN}
          placeholder="เช่น half-half-70"
          required
          spellCheck={false}
          title="a–z ตัวเล็ก 0–9 และขีด (-) เช่น half-half-70"
          value={value}
        />
      </span>
      {slug && !problem ? (
        <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-sm font-medium text-brand-700">
          <Link2 aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{hh69PublicUrl(origin, slug)}</span>
        </span>
      ) : null}
      <span className={problem ? "mt-1 block text-xs font-medium text-danger" : fieldHint}>
        {problem
          ? `ใช้ได้เฉพาะ a–z ตัวเล็ก 0–9 และขีด (-) ยาว ${HH69_SLUG_MIN}–${HH69_SLUG_MAX} ตัว`
          : "ตั้งใหม่ได้ทุกปี เช่น half-half-70 · เปลี่ยนชื่อแล้วลิงก์เดิมจะใช้ไม่ได้"}
      </span>
    </label>
  );
}

/** จำนวนครั้งที่เรียน with − / + and what it means for one class group. */
export function Hh69SessionCountField({ defaultValue, disabled }: { defaultValue: number; disabled: boolean }) {
  const [count, setCount] = useState(defaultValue);
  const valid = Number.isInteger(count) && count >= 1 && count <= HH69_MAX_SESSION_COUNT;
  const step = (delta: number) => setCount((current) => Math.min(HH69_MAX_SESSION_COUNT, Math.max(1, (Number.isInteger(current) ? current : 1) + delta)));
  const stepButton =
    "flex size-11 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-brand-600 transition hover:border-brand-600 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="min-w-0">
      <label className={fieldLabel} htmlFor="hh69-session-count">
        คอร์สนี้เรียนกี่ครั้ง
        <Hh69Required />
      </label>
      <div className="mt-1.5 flex items-center gap-2">
        <button aria-label="ลดจำนวนครั้ง" className={stepButton} disabled={disabled || count <= 1} onClick={() => step(-1)} type="button">
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <span className="relative block w-28">
          <input
            className={`${fieldInputClass("md", { margin: false })} max-w-none pr-12 text-center text-lg font-semibold tabular-nums`}
            disabled={disabled}
            id="hh69-session-count"
            inputMode="numeric"
            max={HH69_MAX_SESSION_COUNT}
            min={1}
            name="sessionCount"
            onChange={(event) => setCount(Number(event.target.value))}
            required
            type="number"
            value={Number.isFinite(count) && count > 0 ? count : ""}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">ครั้ง</span>
        </span>
        <button aria-label="เพิ่มจำนวนครั้ง" className={stepButton} disabled={disabled || count >= HH69_MAX_SESSION_COUNT} onClick={() => step(1)} type="button">
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </div>
      <p className="mt-2 flex items-start gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
        <Repeat aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          {valid ? (
            <>
              ผู้สมัครเลือก <strong>กลุ่มเรียน</strong> 1 กลุ่ม แล้วมาเรียนวันและเวลาเดิมทุกสัปดาห์จนครบ{" "}
              <strong className="tabular-nums">{count}</strong> ครั้ง ไม่ต้องจองทีละครั้ง (กลุ่มสัปดาห์ละครั้งใช้ประมาณ {count} สัปดาห์
              {count > 1 ? ` กลุ่มสัปดาห์ละ 2 ครั้งประมาณ ${Math.ceil(count / 2)} สัปดาห์` : ""} ตั้งวันเรียนของแต่ละกลุ่มที่แท็บกลุ่มและผู้เรียน)
            </>
          ) : (
            `ใส่จำนวนครั้ง 1–${HH69_MAX_SESSION_COUNT}`
          )}
        </span>
      </p>
    </div>
  );
}
