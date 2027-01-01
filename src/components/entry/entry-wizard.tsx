"use client";

import { Loader2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { sendEntry } from "@/app/apply/[slug]/actions";
import { EntrySlipFields } from "@/components/entry-slip-fields";
import { hh69StorageSet, useHh69Stored } from "@/components/hh69/public-storage";
import { HH69_ACCEPT_ID, HH69_TERMS_ID, Hh69TermsStep } from "@/components/hh69/public-terms";
import shakes from "@/components/hh69/public-wizard.module.css";
import { StatusBanner } from "@/components/status-banner";
import { Stepper } from "@/components/ui/stepper";
import { buttonClass, card } from "@/components/ui/styles";
import { formatFee, formatThaiDate, formatThaiTime } from "@/lib/display";
import { type EntryProblem, entryFieldsProblem, entryProblem, settleField } from "@/lib/entries/answer";
import {
  ENTRY_LAST_KEY,
  type EntryDraft,
  type EntryFormStep,
  entryFormStepInfo,
  entryFormSteps,
  entryStepOfField,
  furthestEntryStep,
  readEntryDraft,
  resumeEntryStep,
} from "@/lib/entries/form-steps";
import { type EntryField, type EntryValues, checkEntryValues, emptyEntryValues, entryFieldId, readEntryValues } from "@/lib/entries/input";
import { entryMessages } from "@/lib/entries/labels";
import type { EntryEvent } from "@/lib/entries/load";
import { type EntrySlipField, entrySlipErrors, entrySlipFieldId, entrySlipFields } from "@/lib/entries/pay-fields";
import { bangkokDate } from "@/lib/entries/state";

import { DataList, EntryDataList } from "./entry-data-list";
import { EntryPersonFields, memberIdentity } from "./entry-person-fields";
import { focusField } from "./focus-field";
import { ProblemNotice } from "./problem-notice";

/**
 * The entry form of a competition, step by step like the course sign-up: ผู้สมัคร → ประกาศ → ชำระเงิน →
 * ตรวจและส่ง, without the steps this event does not have. One request at the very end.
 *
 * What is typed stays in the browser until it is sent, because people leave the page to pay in their
 * bank app. The steps stay mounted while another one shows: a browser never gives a chosen file back.
 */
export function EntryWizard({
  draftKey,
  event,
  full,
  intro,
  member,
  payment,
  privacyNotice,
  today: openedOn,
}: {
  draftKey: string;
  event: Pick<EntryEvent, "associationLookup" | "divisions" | "fee" | "id" | "requireAssociation" | "slug" | "terms">;
  /** No seats left: the entry joins the waiting list and nobody is asked for money. */
  full: boolean;
  /** Above the fields: whose entry this is. */
  intro: React.ReactNode;
  /** A signed-in member entering as themselves, from the club's record. */
  member: EntryValues | null;
  /** Where to send the money; null when no slip comes with this form. */
  payment: React.ReactNode;
  privacyNotice: React.ReactNode;
  /** Bangkok date. */
  today: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const stored = useHh69Stored(draftKey);
  const [edits, setEdits] = useState<EntryDraft | null>(null);
  const draft = useMemo(() => edits ?? readEntryDraft(stored), [edits, stored]);
  const [opened, setOpened] = useState<EntryFormStep | null>(null);
  const [readVersion, setReadVersion] = useState<number | null>(null);
  const [hasSlip, setHasSlip] = useState(false);
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [failures, setFailures] = useState(0);
  const [sending, setSending] = useState(false);
  const [today, setToday] = useState(openedOn);

  const locked = member ? memberIdentity.filter((field) => member[field]) : [];
  const typed: EntryValues = { ...emptyEntryValues, ...member, ...draft.values };
  if (member) for (const field of locked) typed[field] = member[field];
  const values = readEntryValues({ get: (field) => typed[field as keyof EntryValues] });

  const termsVersion = event.terms?.version ?? null;
  const accepted = draft.termsVersion === termsVersion;
  // They ticked an older text: staff changed the announcement since.
  const termsChanged = !accepted && draft.termsVersion !== null;
  const read = accepted || !event.terms?.mustScroll || readVersion === termsVersion;

  // Whoever had the payment step open may have sent the money before the last seat went: they can still attach the slip.
  const mayHavePaid = full && draft.step === "pay";
  const steps = entryFormSteps({ hasPay: Boolean(payment) && (!full || mayHavePaid), hasTerms: Boolean(event.terms) });
  const step =
    opened && steps.includes(opened)
      ? opened
      : resumeEntryStep(steps, draft.step, { person: !entryFieldsProblem(checkEntryValues(values, event)), terms: accepted });
  const position = steps.indexOf(step);

  const errors = problem?.errors ?? {};
  const wrongIds = Object.keys(errors).map(domId);
  const shakeClass = (id: string) => (wrongIds.includes(id) ? (failures % 2 ? shakes.shakeA : shakes.shakeB) : "");

  function domId(field: string) {
    return field === "terms" ? (read ? HH69_ACCEPT_ID : HH69_TERMS_ID) : entryFieldId(field);
  }

  function keep(change: Partial<EntryDraft>) {
    const next = { ...draft, ...change };
    setEdits(next);
    hh69StorageSet(draftKey, JSON.stringify(next));
    // From now on the page stays where it is, also when what was typed would open another step.
    setOpened(step);
  }

  function attachSlip(has: boolean) {
    setHasSlip(has);
    if (!has) return;
    // Mostly the entrant's own transfer of today; both can be changed. The page may have been open since yesterday.
    const date = bangkokDate(new Date());
    const { payerName, transferredDate, transferredTime } = draft.pay;
    setToday(date);
    keep({ pay: { payerName: payerName || `${values.first_name} ${values.last_name}`.trim(), transferredDate: transferredDate || date, transferredTime } });
    setProblem(null);
  }

  const settle = (field: string) => setProblem((current) => settleField(current, field));

  function go(target: EntryFormStep) {
    if (sending) return;
    flushSync(() => {
      keep({ step: furthestEntryStep(steps, draft.step, target) });
      setProblem(null);
      setOpened(target);
    });
    topRef.current?.scrollIntoView({ block: "start" });
    titleRef.current?.focus({ preventScroll: true });
  }

  /** Says what is wrong above the button and brings the first wrong field into view. */
  function fail(target: EntryFormStep, found: EntryProblem) {
    flushSync(() => {
      setProblem(found);
      setFailures((count) => count + 1);
      setOpened(target);
    });
    const [first] = Object.keys(found.errors ?? {});
    if (first) focusField(domId(first));
  }

  /** What still has to be done on one step; null = in order. */
  function missing(key: EntryFormStep): EntryProblem | null {
    if (key === "person") return entryFieldsProblem(checkEntryValues(values, event));
    if (key === "terms" && !read) return entryFieldsProblem({ terms: "ยังอ่านประกาศไม่จบ เลื่อนลงให้ถึงข้อสุดท้าย" });
    if (key === "terms" && !accepted) return entryFieldsProblem({ terms: "ยังไม่ได้ติ๊กช่องรับทราบ" });
    // On a full event the slip is only for whoever has paid already.
    const paid = !full || hasSlip || Object.values(draft.pay).some(Boolean);
    return key === "pay" && paid ? entryFieldsProblem(entrySlipErrors({ ...draft.pay, hasFile: hasSlip }, new Date())) : null;
  }

  function submit(press: React.FormEvent<HTMLFormElement>) {
    // The slip picker stops the form while it is still shrinking the photo and while the phone is offline.
    const stopped = press.isDefaultPrevented();
    press.preventDefault();
    if (sending) return;
    // It says why itself, next to the slip.
    if (step === "pay" && stopped) return focusField(entrySlipFieldId("slip"));
    if (step !== "confirm") {
      const found = missing(step);
      return found ? fail(step, found) : go(steps[position + 1]);
    }
    for (const key of steps) {
      const found = missing(key);
      if (found) return fail(key, found);
    }
    if (stopped) return fail("confirm", entryProblem("entry-network"));
    void send();
  }

  async function send() {
    if (!formRef.current) return;
    const data = new FormData(formRef.current);
    if (member) data.set("self", "1");
    if (termsVersion !== null) data.set("terms_version", String(termsVersion));
    if (!hasSlip) for (const field of entrySlipFields) data.delete(field);

    // The page goes on showing this entry when the browser's copy is cleared below.
    keep({});
    setSending(true);
    setProblem(null);
    const answer = await sendEntry(event.slug, data).catch(() => entryProblem("entry-network"));
    if (answer.ok) {
      // The button keeps saying "กำลังส่ง" until the entrant's own page is there.
      hh69StorageSet(draftKey, null);
      hh69StorageSet(ENTRY_LAST_KEY, JSON.stringify({ event: event.id, ref: answer.ref }));
      router.replace(answer.path);
      return;
    }
    setSending(false);
    const [first] = Object.keys(answer.errors ?? {}) as (EntryField | EntrySlipField)[];
    if (first === "terms") {
      // The new text comes with the refresh; it takes the tick away by its version number.
      go("terms");
      setProblem(answer);
      router.refresh();
      return;
    }
    // An answer with a way out (look the entry up, sign in) stays next to the button that was pressed.
    fail(first && !answer.help ? entryStepOfField(first) : "confirm", answer);
  }

  const afterSending = full
    ? "ที่นั่งเต็มแล้ว ใบสมัครนี้จะเข้าคิวสำรอง"
    : event.fee > 0 && !payment
      ? `ค่าสมัคร ${formatFee(event.fee)} ยังไม่ต้องโอนตอนนี้ วิธีโอนจะขึ้นที่หน้าใบสมัครหลังส่ง`
      : "ส่งแล้วจะได้เลขที่ใบสมัคร ใช้ดูสถานะได้ตลอดโดยไม่ต้องมีบัญชี";

  const editButton = (target: EntryFormStep, heading: string) => (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-base font-semibold text-ink">{heading}</h3>
      <button className={buttonClass("ghost")} onClick={() => go(target)} type="button">
        <Pencil aria-hidden="true" className="size-4" />
        แก้ไข<span className="sr-only">{heading}</span>
      </button>
    </div>
  );

  return (
    <div className="scroll-mt-3" ref={topRef}>
      <Stepper current={position} onGo={(index) => go(steps[index])} steps={steps.map((key) => ({ key, ...entryFormStepInfo[key] }))} />

      <section aria-labelledby="entry-step-title" className={`${card} mt-4 sm:px-6`}>
        <p className="text-sm text-ink-muted">
          ขั้นที่ {position + 1} จาก {steps.length}
        </p>
        <h2 className="text-h2 font-semibold text-ink outline-none" id="entry-step-title" ref={titleRef} tabIndex={-1}>
          {entryFormStepInfo[step].title}
        </h2>

        {/* method="post": a press before the page is ready must not put what was typed into the address. */}
        <form className="mt-4" method="post" noValidate onSubmit={submit} ref={formRef}>
          <div className="grid gap-4" hidden={step !== "person"}>
            <p className="text-base text-ink-muted">กรอกตามข้อมูลพนักงาน ช่องที่มี * ต้องกรอก</p>
            {intro}
            <EntryPersonFields
              errors={errors}
              event={event}
              locked={locked}
              lockedNote="ชื่อและรหัสมาจากข้อมูลสมาชิกของคุณ ถ้าไม่ถูกต้อง แจ้งเจ้าหน้าที่ชมรม"
              onChange={(field, value) => {
                keep({ values: { ...draft.values, [field]: value } });
                settle(field);
              }}
              shakeClass={shakeClass}
              values={typed}
            />
          </div>

          {event.terms ? (
            <div className="grid gap-4" hidden={step !== "terms"}>
              {termsChanged ? <StatusBanner tone="warning">{entryMessages["terms-changed"]}</StatusBanner> : null}
              <Hh69TermsStep
                accepted={accepted}
                invalidAccept={wrongIds.includes(HH69_ACCEPT_ID)}
                invalidBox={wrongIds.includes(HH69_TERMS_ID)}
                key={event.terms.version}
                markdown={event.terms.markdown}
                mustScroll={event.terms.mustScroll}
                noun="ประกาศ"
                onAcceptChange={(checked) => {
                  if (checked && !read) return fail("terms", missing("terms") ?? entryProblem("entry-invalid"));
                  keep({ termsVersion: checked ? termsVersion : null });
                  settle("terms");
                }}
                onReachEnd={() => {
                  setReadVersion(termsVersion);
                  settle("terms");
                }}
                reached={read}
                shakeClass={shakeClass}
              />
            </div>
          ) : null}

          {steps.includes("pay") ? (
            <div className="grid gap-5" hidden={step !== "pay"}>
              {full ? (
                <StatusBanner title="ที่นั่งเต็มแล้ว ยังไม่ต้องโอนเงิน" tone="warning">
                  ถ้าโอนไปแล้ว แนบสลิปที่นี่ ชมรมจะตรวจให้ ถ้ายังไม่ได้โอน กดถัดไปได้เลย
                </StatusBanner>
              ) : (
                <>
                  <p className="text-base text-ink">
                    {event.requireAssociation ? "รับเฉพาะสมาชิกสมาคมสโมสร ชมรมตรวจเลขสมาชิกทุกใบสมัคร ถ้าไม่ผ่าน ชมรมจะคืนเงินให้" : "ถ้าชมรมไม่รับใบสมัครนี้ จะคืนเงินให้"}
                  </p>
                  {payment}
                  <p className="text-base text-ink-muted">โอนแล้วกลับมาที่หน้านี้เพื่อแนบสลิป ข้อมูลที่กรอกไว้ยังอยู่</p>
                </>
              )}
              <EntrySlipFields
                errors={errors}
                onChange={(field, value) => {
                  keep({ pay: { ...draft.pay, [field]: value } });
                  settle(field);
                }}
                onFile={attachSlip}
                required={!full}
                today={today}
                values={draft.pay}
              />
            </div>
          ) : null}

          {step === "confirm" ? (
            <div className="grid gap-5">
              <div className="grid gap-1">
                {editButton("person", "ผู้สมัคร")}
                <EntryDataList values={values} />
              </div>
              {hasSlip ? (
                <div className="grid gap-1">
                  {editButton("pay", "การชำระเงิน")}
                  <DataList
                    rows={[
                      ["ค่าสมัคร", formatFee(event.fee)],
                      ["ชื่อบัญชีที่โอน", draft.pay.payerName],
                      ["วันและเวลาที่โอน", `${formatThaiDate(draft.pay.transferredDate)} · ${formatThaiTime(draft.pay.transferredTime)}`],
                      ["สลิป", "แนบแล้ว"],
                    ]}
                  />
                </div>
              ) : null}
              <div className="grid gap-2 text-sm text-ink-muted">
                <p className="text-base text-ink">{afterSending}</p>
                {privacyNotice}
              </div>
            </div>
          ) : null}

          <div className="mt-6 border-t border-line pt-4">
            <ProblemNotice problem={problem} signInTo={`/apply/${event.slug}`} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              {position > 0 ? (
                <button className={buttonClass("secondary", "lg")} disabled={sending} onClick={() => go(steps[position - 1])} type="button">
                  ย้อนกลับ
                </button>
              ) : (
                <span aria-hidden="true" className="hidden sm:block" />
              )}
              <button aria-busy={sending || undefined} className={`${buttonClass(step === "confirm" ? "gold" : "primary", "lg")} w-full sm:w-auto sm:min-w-44`} type="submit">
                {sending ? (
                  <>
                    <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                    กำลังส่ง…
                  </>
                ) : step === "confirm" ? (
                  "ส่งใบสมัคร"
                ) : (
                  "ถัดไป"
                )}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
