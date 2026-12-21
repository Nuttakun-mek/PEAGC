"use client";

import { AlertTriangle, Hourglass, Loader2, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { hh69ConfirmBooking } from "@/app/enroll/actions";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import { hh69FormatCountdown } from "@/lib/hh69/clock";
import type { Hh69Step } from "@/lib/hh69/errors";
import {
  HH69_POLL_JITTER_MS,
  hh69CohortPhase,
  hh69DiffAvailability,
  hh69LostRoundsMessage,
  type Hh69Phase,
  type Hh69PublicCohort,
  hh69ResolveBookingError,
  hh69RoundStatus,
} from "@/lib/hh69/public";
import { hh69RoundSessions, hh69RoundWeekdays, hh69Schedule } from "@/lib/hh69/series";
import type { Hh69Availability, Hh69AvailabilityRound, Hh69BookingResult } from "@/lib/hh69/types";
import {
  HH69_EMPTY_DRAFT,
  HH69_FIELDS,
  type Hh69ApplicantDraft,
  hh69ApplicantProblemMessage,
  type Hh69Field,
  hh69ValidateApplicant,
} from "@/lib/hh69/validation";

import { Hh69ConfirmSummary } from "./public-confirm";
import { Hh69Done, type Hh69DoneRecord } from "./public-done";
import { hh69FieldDomId, Hh69ApplicantFields } from "./public-fields";
import { Hh69PublicHeader } from "./public-header";
import { Hh69MemberPrefill } from "./public-member-prefill";
import { HH69_ROUNDS_HEAD_ID, hh69RoundBlockedReason, hh69RoundDomId, Hh69RoundsStep } from "./public-rounds";
import { HH69_STEPS, Hh69Stepper } from "./public-stepper";
import { HH69_DRAFT_KEY, hh69DoneKey, hh69ParseJson, hh69StorageSet, useHh69Stored } from "./public-storage";
import { HH69_ACCEPT_ID, HH69_TERMS_ID, Hh69TermsStep } from "./public-terms";
import { useHh69Availability } from "./use-hh69-availability";
import { useHh69ClockOffset, useHh69Now } from "./use-hh69-clock";
import styles from "./public-wizard.module.css";

const TOAST_MS = 5000;

type Notice = { message: string; step: Hh69Step; targets: string[]; tone: "danger" | "warning" };
type FailOptions = { scroll?: boolean; step?: Hh69Step; tone?: Notice["tone"] };

function readDraft(stored: string | null): Hh69ApplicantDraft {
  const parsed = hh69ParseJson<Record<string, unknown>>(stored);
  const draft = { ...HH69_EMPTY_DRAFT };
  if (parsed && typeof parsed === "object") {
    for (const field of HH69_FIELDS) {
      const value = parsed[field];
      if (typeof value === "string") draft[field] = value.slice(0, 120);
    }
  }
  return draft;
}

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function inViewport(element: Element) {
  const rect = element.getBoundingClientRect();
  const height = window.visualViewport?.height ?? window.innerHeight;
  return rect.top >= 0 && rect.bottom <= height + 4;
}

/** Scrolls to an element (gently, unless motion is reduced) and focuses it or its first control. */
function revealAndFocus(id: string, scroll: boolean) {
  const element = document.getElementById(id);
  if (!element) return;
  if (scroll) {
    const tall = element.getBoundingClientRect().height > (window.visualViewport?.height ?? window.innerHeight) * 0.6;
    element.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: tall ? "nearest" : "center" });
  }
  const control = element.matches("input, textarea, select, button, [tabindex]")
    ? element
    : element.querySelector<HTMLElement>("input, textarea, select, button, [tabindex]");
  control?.focus({ preventScroll: true });
}

/**
 * The public sign-up wizard (spec §7): 1 ข้อมูลผู้สมัคร → 2 ข้อกำหนด → 3 เลือกกลุ่มเรียน → 4 ยืนยัน → 5 เสร็จสิ้น.
 *
 * "ถัดไป" / "ยืนยัน" are never disabled: when something is missing the applicant gets an alert
 * above the button saying what, the offending fields/boxes turn red and shake, the first one is
 * scrolled to and focused, and a toast repeats the message when the alert is off-screen. Seat
 * numbers refresh every ~3 s; the opening moment follows the server clock.
 */
export function Hh69Wizard({
  cohort,
  contactText,
  initialAvailability,
  pageTitle,
  preview,
}: {
  cohort: Hh69PublicCohort;
  contactText: string;
  initialAvailability: Hh69Availability;
  pageTitle: string;
  preview: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Hh69Step>(1);
  const [edits, setEdits] = useState<Hh69ApplicantDraft | null>(null);
  const storedDraft = useHh69Stored(HH69_DRAFT_KEY);
  const draft = useMemo(() => edits ?? readDraft(storedDraft), [edits, storedDraft]);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Hh69Field, string>>>({});
  const [reachedVersion, setReachedVersion] = useState<number | null>(null);
  const [acceptedVersion, setAcceptedVersion] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [shake, setShake] = useState<{ nonce: number; targets: string[] }>({ nonce: 0, targets: [] });
  const [toast, setToast] = useState<{ id: number; message: string; tone: Notice["tone"] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<Hh69DoneRecord | null>(null);
  const storedDone = useHh69Stored(hh69DoneKey(cohort.id));
  const previousDone = useMemo(() => hh69ParseJson<Hh69DoneRecord>(storedDone), [storedDone]);

  const alertRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const toastTimers = useRef<{ check: number; hide: number }>({ check: 0, hide: 0 });
  const refreshedForVersion = useRef<number | null>(null);

  const offset = useHh69ClockOffset();
  const nowMs = useHh69Now(offset, Date.parse(initialAvailability.server_now));

  const { data, flash, gone, markFull, offline, reload } = useHh69Availability(cohort.id, initialAvailability, {
    onUpdate: (prev, next) => onSnapshot(prev, next),
    previewCohort: preview ? cohort : null,
  });

  // Timing and limits from the latest snapshot (staff may move them while the page is open).
  const live = {
    close_at: data.cohort.close_at,
    max_per_person: data.cohort.max_per_person,
    mode: data.cohort.mode,
    open_at: data.cohort.open_at,
  };
  const phase: Hh69Phase = gone ? "closed" : hh69CohortPhase(live, nowMs);
  // Course length and no-class days: the live snapshot first (staff may change them), else the page load.
  const schedule = hh69Schedule({
    session_count: data.cohort.session_count ?? cohort.session_count,
    skip_dates: data.cohort.skip_dates ?? cohort.skip_dates,
  });
  const rounds = data.rounds;
  const statusOf = (round: Hh69AvailabilityRound) => hh69RoundStatus(round, phase);
  const selectedRounds = rounds.filter((round) => selected.includes(round.id));
  const termsReached = !cohort.must_scroll || reachedVersion === cohort.terms_version;
  const termsAccepted = acceptedVersion === cohort.terms_version;
  const openAtMs = live.open_at ? Date.parse(live.open_at) : null;
  const closeAtMs = live.close_at ? Date.parse(live.close_at) : null;
  const openText = live.open_at ? formatThaiDateTime(live.open_at) : "";

  // Reload the numbers the moment registration opens or closes (plus jitter, so 500 phones spread out).
  useEffect(() => {
    const timers = [openAtMs, closeAtMs]
      .filter((at): at is number => at !== null && !Number.isNaN(at))
      .map((at) => at - (Date.now() + offset))
      .filter((delay) => delay > -1000 && delay < 2_000_000_000)
      .map((delay) => window.setTimeout(reload, Math.max(0, delay) + Math.random() * HH69_POLL_JITTER_MS));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [openAtMs, closeAtMs, offset, reload]);

  useEffect(() => {
    const timers = toastTimers.current;
    return () => {
      window.clearTimeout(timers.check);
      window.clearTimeout(timers.hide);
    };
  }, []);

  const shakeClass = (domId: string) => (shake.targets.includes(domId) ? (shake.nonce % 2 ? styles.shakeA : styles.shakeB) : "");
  const noticeHere = notice && notice.step === step ? notice : null;
  const invalidIds = noticeHere?.targets ?? [];

  function showToast(message: string, tone: Notice["tone"]) {
    window.clearTimeout(toastTimers.current.hide);
    setToast({ id: Date.now(), message, tone });
    toastTimers.current.hide = window.setTimeout(() => setToast(null), TOAST_MS);
  }

  /** The applicant cannot go on: alert above the button, red + shake, scroll/focus, toast if needed. */
  function fail(message: string, targets: string[], options: FailOptions = {}) {
    const target = options.step ?? step;
    const tone = options.tone ?? "danger";
    flushSync(() => {
      setNotice({ message, step: target, targets, tone });
      setShake((current) => ({ nonce: current.nonce + 1, targets }));
      if (target !== step) setStep(target);
    });
    if (targets[0]) revealAndFocus(targets[0], options.scroll ?? true);
    else alertRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "nearest" });
    window.clearTimeout(toastTimers.current.check);
    toastTimers.current.check = window.setTimeout(() => {
      if (alertRef.current && !inViewport(alertRef.current)) showToast(message, tone);
    }, 650);
  }

  function go(target: Hh69Step) {
    flushSync(() => {
      setNotice((current) => (current && current.step === target ? current : null));
      setShake({ nonce: 0, targets: [] });
      setStep(target);
    });
    topRef.current?.scrollIntoView({ block: "start" });
    headingRef.current?.focus({ preventScroll: true });
  }

  /** A newer availability snapshot arrived (polling). */
  function onSnapshot(prev: Hh69Availability, next: Hh69Availability) {
    if (step === 5 || submitting) return;
    if (!preview && next.cohort.terms_version !== cohort.terms_version && refreshedForVersion.current !== next.cohort.terms_version) {
      // Staff edited the terms: fetch the new text; the old "รับทราบ" no longer counts.
      refreshedForVersion.current = next.cohort.terms_version;
      router.refresh();
    }
    const diff = hh69DiffAvailability(prev, next, selected);
    const lost = [...diff.becameFull, ...diff.becameClosed];
    if (!lost.length) return;
    setSelected((current) => current.filter((id) => !lost.includes(id)));
    const message = hh69LostRoundsMessage(diff, next.rounds);
    const targets = lost.map(hh69RoundDomId);
    if (step === 3 || step === 4) fail(message, targets, { scroll: step === 4, step: 3, tone: "warning" });
    else setNotice({ message, step: 3, targets, tone: "warning" });
  }

  function changeField(field: Hh69Field, value: string) {
    const next = { ...draft, [field]: value };
    setEdits(next);
    hh69StorageSet(HH69_DRAFT_KEY, JSON.stringify(next));
    if (Object.keys(fieldErrors).length) {
      // Fields already marked red update as they are fixed; untouched fields are not flagged early.
      const check = hh69ValidateApplicant(next, cohort);
      const remaining: Partial<Record<Hh69Field, string>> = {};
      for (const key of Object.keys(fieldErrors) as Hh69Field[]) {
        if (!check.ok && check.errors[key]) remaining[key] = check.errors[key];
      }
      setFieldErrors(remaining);
      if (!Object.keys(remaining).length && notice?.step === 1) setNotice(null);
    }
  }

  /** Signed-in members: their own member data into the form, so the employee code is the approved one. */
  function fillFromMember(values: Partial<Hh69ApplicantDraft>) {
    const next = { ...draft };
    for (const field of HH69_FIELDS) if (values[field]) next[field] = values[field];
    setEdits(next);
    hh69StorageSet(HH69_DRAFT_KEY, JSON.stringify(next));
    setFieldErrors({});
    if (notice?.step === 1) setNotice(null);
  }

  function roundsProblem(): { message: string; targets: string[] } | null {
    if (phase === "before") return { message: `ยังไม่ถึงเวลาเปิดรับสมัคร ระบบจะเปิด ${openText}`, targets: [HH69_ROUNDS_HEAD_ID] };
    if (phase !== "open") return { message: "ทุกกลุ่มเต็มหรือปิดรับแล้ว", targets: [HH69_ROUNDS_HEAD_ID] };
    if (selectedRounds.some((round) => statusOf(round) === "open")) return null;
    if (!rounds.some((round) => statusOf(round) === "open")) return { message: "ทุกกลุ่มเต็มหรือปิดรับแล้ว", targets: [HH69_ROUNDS_HEAD_ID] };
    return { message: "ยังไม่ได้เลือกกลุ่มเรียน", targets: [HH69_ROUNDS_HEAD_ID] };
  }

  function toggleRound(roundId: string) {
    const round = rounds.find((item) => item.id === roundId);
    if (!round) return;
    const domId = hh69RoundDomId(roundId);
    if (selected.includes(roundId)) {
      setSelected((current) => current.filter((id) => id !== roundId));
      return;
    }
    const status = statusOf(round);
    if (status === "waiting") return fail(`ยังไม่ถึงเวลาเปิดรับสมัคร ระบบจะเปิด ${openText}`, [domId], { scroll: false });
    const blocked = hh69RoundBlockedReason(status);
    if (blocked) return fail(blocked, [domId], { scroll: false });
    const max = live.max_per_person;
    if (max <= 1) setSelected([roundId]);
    else if (selected.length >= max) return fail(`เลือกได้สูงสุด ${max} กลุ่ม แตะกลุ่มที่เลือกไว้เพื่อยกเลิกก่อน`, [domId], { scroll: false });
    else setSelected((current) => [...current, roundId]);
    if (notice?.step === 3) setNotice(null);
  }

  function next() {
    if (step === 1) {
      const check = hh69ValidateApplicant(draft, cohort);
      if (!check.ok) {
        setFieldErrors(check.errors);
        return fail(hh69ApplicantProblemMessage(check.fields), check.fields.map(hh69FieldDomId));
      }
      setFieldErrors({});
      return go(2);
    }
    if (step === 2) {
      if (!termsReached) return fail("ยังอ่านข้อกำหนดไม่จบ เลื่อนลงให้ถึงข้อสุดท้าย", [HH69_TERMS_ID]);
      if (!termsAccepted) return fail("ยังไม่ได้ติ๊กช่องรับทราบ", [HH69_ACCEPT_ID]);
      return go(3);
    }
    if (step === 3) {
      const problem = roundsProblem();
      if (problem) return fail(problem.message, problem.targets);
      // Drop picks that became unavailable without a snapshot message (e.g. after closing a round).
      setSelected((current) => current.filter((id) => rounds.some((round) => round.id === id && statusOf(round) === "open")));
      return go(4);
    }
    if (step === 4) void confirm();
  }

  async function confirm() {
    if (submitting) return;
    const check = hh69ValidateApplicant(draft, cohort);
    if (!check.ok) {
      setFieldErrors(check.errors);
      return fail(hh69ApplicantProblemMessage(check.fields), check.fields.map(hh69FieldDomId), { step: 1 });
    }
    if (!termsAccepted || acceptedVersion === null) {
      setAcceptedVersion(null);
      return fail(acceptedVersion !== null ? "ข้อกำหนดเพิ่งถูกแก้ไข กรุณาอ่านและรับทราบอีกครั้ง" : "ยังไม่ได้ติ๊กช่องรับทราบ", [HH69_ACCEPT_ID], { step: 2 });
    }
    const problem = roundsProblem();
    if (problem) return fail(problem.message, problem.targets, { step: 3 });
    const picks = selectedRounds.filter((round) => statusOf(round) === "open");
    const roundIds = picks.map((round) => round.id);

    setSubmitting(true);
    setNotice(null);
    let result: Hh69BookingResult;
    try {
      result = preview
        ? {
            confirmedAt: new Date(Date.now() + offset).toISOString(),
            items: picks.map((round) => ({ capacity: round.capacity, queueNo: Math.min(round.capacity, round.booked + 1), roundId: round.id })),
            ok: true,
            ref: "GC-000000",
          }
        : await hh69ConfirmBooking({
            applicant: check.value,
            cohortId: cohort.id,
            roundIds,
            termsVersion: acceptedVersion,
          });
    } catch {
      result = { code: "NETWORK", ok: false };
    } finally {
      setSubmitting(false);
    }

    if (result.ok) {
      const record: Hh69DoneRecord = {
        cohortTitle: cohort.title,
        confirmedAt: result.confirmedAt,
        items: result.items.map((item) => {
          const round = rounds.find((candidate) => candidate.id === item.roundId);
          return {
            capacity: item.capacity,
            coach: round?.coach ?? "",
            ends_at: round?.ends_at ?? result.confirmedAt,
            location: round?.location ?? "",
            queueNo: item.queueNo,
            roundId: item.roundId,
            sessions: round ? hh69RoundSessions(round, schedule).map((session) => session.date) : undefined,
            starts_at: round?.starts_at ?? result.confirmedAt,
            weekdays: round ? hh69RoundWeekdays(round) : undefined,
          };
        }),
        name: `${check.value.first_name} ${check.value.last_name}${check.value.nickname ? ` (${check.value.nickname})` : ""}`,
        preview,
        ref: result.ref,
        test: cohort.is_test,
      };
      record.items.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
      if (!preview) {
        hh69StorageSet(HH69_DRAFT_KEY, null);
        hh69StorageSet(hh69DoneKey(cohort.id), JSON.stringify(record));
      }
      setEdits(null);
      setSelected([]);
      setDone(record);
      go(5);
      return;
    }

    const view = hh69ResolveBookingError(result.code, result.detail, rounds);
    if (view.deselect.length) {
      setSelected((current) => current.filter((id) => !view.deselect.includes(id)));
      if (result.code === "FULL") view.deselect.forEach(markFull);
      reload();
    }
    if (view.clearTerms) {
      setAcceptedVersion(null);
      setReachedVersion(null);
      if (!preview) router.refresh();
    }
    if (view.fields.length) setFieldErrors(Object.fromEntries(view.fields.map((field) => [field, view.message])));
    if (view.step === "home") {
      fail(view.message, [], { step: 1 });
      if (!preview) router.refresh();
      return;
    }
    const targets =
      view.step === 1
        ? view.fields.map(hh69FieldDomId)
        : view.step === 2
          ? [HH69_ACCEPT_ID]
          : view.step === 3
            ? view.deselect.length
              ? view.deselect.map(hh69RoundDomId)
              : [HH69_ROUNDS_HEAD_ID]
            : [];
    fail(view.message, targets, { step: view.step });
  }

  function startOver() {
    hh69StorageSet(HH69_DRAFT_KEY, null);
    setDone(null);
    setEdits({ ...HH69_EMPTY_DRAFT });
    setFieldErrors({});
    setAcceptedVersion(null);
    setReachedVersion(null);
    setSelected([]);
    go(1);
  }

  const stepInfo = HH69_STEPS[step - 1];
  const showCountdownBar = phase === "before" && openAtMs !== null && step < 5;
  const validApplicant = step === 4 ? hh69ValidateApplicant(draft, cohort) : null;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {offline ? (
        <div className="sticky top-0 z-30 border-b border-warning/30 bg-warning-bg" role="status">
          <p className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-2 text-sm font-medium text-warning">
            <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            การเชื่อมต่อขาด ตัวเลขอาจไม่ล่าสุด
          </p>
        </div>
      ) : null}

      <Hh69PublicHeader cohortTitle={cohort.title} pageTitle={pageTitle}>
        {showCountdownBar ? (
          <div className="border-t border-brand-600/15 bg-brand-50">
            <p className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 py-2 text-sm font-medium text-brand-600">
              <Hourglass className="size-4 shrink-0" aria-hidden="true" />
              เปิดรับในอีก
              <span className="text-base font-semibold tabular-nums" suppressHydrationWarning>
                {hh69FormatCountdown((openAtMs ?? 0) - nowMs)}
              </span>
            </p>
          </div>
        ) : null}
      </Hh69PublicHeader>

      <main className="mx-auto w-full max-w-2xl px-4 pb-12 pt-4" ref={topRef} style={{ scrollMarginTop: offline ? 48 : 8 }}>
        {preview ? (
          <p className="mb-3 rounded-lg border border-warning/30 bg-warning-bg px-4 py-2.5 text-sm font-medium text-warning">
            โหมดตัวอย่าง ข้อมูลทั้งหมดสมมุติ กดยืนยันแล้วไม่ได้สมัครจริง
          </p>
        ) : null}
        {cohort.is_test ? (
          <p className="mb-3 rounded-lg border border-warning/30 bg-warning-bg px-4 py-2.5 text-sm font-medium text-warning">
            โครงการทดสอบ ใช้ลองระบบเท่านั้น ไม่ใช่การสมัครเรียนจริง ถ้าต้องการสมัครจริง ใช้ลิงก์จากประกาศของชมรม
          </p>
        ) : null}
        {previousDone && !done && step < 5 ? (
          <div className="mb-3 flex flex-col gap-2 rounded-lg border border-success/30 bg-success-bg px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium text-success">
              เครื่องนี้สมัครโครงการนี้ไปแล้ว เลขที่ <span className="font-semibold tabular-nums">{previousDone.ref}</span>
            </p>
            <button
              className={`${buttonClass("secondary", "md")} min-h-11`}
              onClick={() => {
                setDone(previousDone);
                go(5);
              }}
              type="button"
            >
              ดูรายละเอียดการสมัคร
            </button>
          </div>
        ) : null}

        {(phase === "after" || phase === "closed") && step < 5 ? (
          <div className="mb-3 rounded-lg border border-line bg-white px-4 py-3" role="status">
            <p className="text-base font-semibold text-ink">ปิดรับสมัครแล้ว</p>
            {contactText.trim() ? <p className="mt-0.5 whitespace-pre-line text-sm text-ink-muted">{contactText}</p> : null}
          </div>
        ) : null}

        <Hh69Stepper current={step} onGo={(target) => (target < step && step < 5 ? go(target) : undefined)} />

        <section aria-labelledby="hh69-step-title" className={`${card} mt-4 px-4 sm:px-6`}>
          <p className="text-sm text-ink-muted">ขั้นที่ {step} จาก 5</p>
          <h2 className="text-h2 font-semibold text-ink outline-none" id="hh69-step-title" ref={headingRef} tabIndex={-1}>
            {stepInfo.title}
          </h2>

          {step === 5 && done ? (
            <div className="mt-4">
              <Hh69Done contactText={contactText} onStartOver={startOver} pageTitle={pageTitle} record={done} />
            </div>
          ) : (
            <form
              className="mt-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                next();
              }}
            >
              {step === 1 ? (
                <>
                  <p className="mb-4 text-base text-ink-muted">กรอกตามข้อมูลพนักงาน ช่องที่มี * ต้องกรอก</p>
                  {preview ? null : <Hh69MemberPrefill onFill={fillFromMember} />}
                  <Hh69ApplicantFields cohort={cohort} draft={draft} errors={fieldErrors} onChange={changeField} shakeClass={shakeClass} />
                </>
              ) : null}

              {step === 2 ? (
                <Hh69TermsStep
                  accepted={termsAccepted}
                  invalidAccept={invalidIds.includes(HH69_ACCEPT_ID)}
                  invalidBox={invalidIds.includes(HH69_TERMS_ID)}
                  key={cohort.terms_version}
                  markdown={cohort.terms_md}
                  mustScroll={cohort.must_scroll}
                  onAcceptChange={(checked) => {
                    if (checked && !termsReached) {
                      fail("ยังอ่านข้อกำหนดไม่จบ เลื่อนลงให้ถึงข้อสุดท้าย", [HH69_TERMS_ID]);
                      return;
                    }
                    setAcceptedVersion(checked ? cohort.terms_version : null);
                    if (checked && notice?.step === 2) setNotice(null);
                  }}
                  onReachEnd={() => setReachedVersion(cohort.terms_version)}
                  reached={termsReached}
                  shakeClass={shakeClass}
                />
              ) : null}

              {step === 3 ? (
                <Hh69RoundsStep
                  closeAt={live.close_at}
                  contactText={contactText}
                  flash={flash}
                  invalidIds={invalidIds}
                  maxPerPerson={live.max_per_person}
                  nowMs={nowMs}
                  onToggle={toggleRound}
                  openAt={live.open_at}
                  phase={phase}
                  rounds={rounds}
                  schedule={schedule}
                  selected={selected}
                  shakeClass={shakeClass}
                  statusOf={statusOf}
                />
              ) : null}

              {step === 4 ? (
                <>
                  {validApplicant?.ok ? <Hh69ConfirmSummary applicant={validApplicant.value} onEdit={go} rounds={selectedRounds} schedule={schedule} /> : null}
                  <p className="mt-4 text-sm text-ink-muted">กดยืนยันแล้วที่นั่งจะเป็นของคุณทันที ถ้าต้องการยกเลิกภายหลัง ติดต่อชมรม</p>
                </>
              ) : null}

              <div className="mt-6 border-t border-line pt-4">
                {noticeHere ? (
                  <div
                    className={`mb-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium ${
                      noticeHere.tone === "warning" ? "border-warning/30 bg-warning-bg text-warning" : "border-danger/30 bg-danger-bg text-danger"
                    }`}
                    ref={alertRef}
                    role="alert"
                  >
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p>{noticeHere.message}</p>
                  </div>
                ) : null}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                  {step > 1 ? (
                    <button className={buttonClass("secondary", "lg")} onClick={() => go((step - 1) as Hh69Step)} type="button">
                      ย้อนกลับ
                    </button>
                  ) : (
                    <span aria-hidden="true" className="hidden sm:block" />
                  )}
                  <button aria-busy={submitting || undefined} className={`${buttonClass(step === 4 ? "gold" : "primary", "lg")} w-full sm:w-auto sm:min-w-44`} type="submit">
                    {step === 4 ? (
                      submitting ? (
                        <>
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          กำลังยืนยัน…
                        </>
                      ) : (
                        "ยืนยัน"
                      )
                    ) : (
                      "ถัดไป"
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </section>
      </main>

      {toast ? (
        <div aria-hidden="true" className="pointer-events-none fixed inset-x-4 top-3 z-50 flex justify-center">
          <div
            className={`${styles.toast} pointer-events-auto flex max-w-md items-start gap-2 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
              toast.tone === "warning" ? "border-warning/30 bg-warning-bg text-warning" : "border-danger/30 bg-danger-bg text-danger"
            }`}
            key={toast.id}
            onClick={() => setToast(null)}
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>{toast.message}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
