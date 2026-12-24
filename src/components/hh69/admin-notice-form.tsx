"use client";

import { Send } from "lucide-react";
import { useState } from "react";

import { hh69SendNotice } from "@/app/admin/enroll/notice-actions";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldHint, fieldInput, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import {
  HH69_NOTICE_BODY_MAX,
  HH69_NOTICE_SUBJECT_MAX,
  type Hh69NoticeAudience,
  type Hh69NoticeClass,
  type Hh69NoticeTarget,
  hh69NoticeAudienceNames,
  hh69NoticeChoice,
  hh69NoticeCount,
} from "@/lib/hh69/notices";

const AUDIENCES: Hh69NoticeAudience[] = ["project", "group", "class"];

/**
 * The form inside "เขียนประกาศ": who gets it, subject and text. Before sending it says how many get
 * it in the app and how many staff must call. `requestKey` is new each time the page is drawn, so a
 * second tap of the same form is not a second notice.
 */
export function Hh69NoticeForm({
  classes,
  cohortId,
  disabled,
  groups,
  requestKey,
  targets,
}: {
  classes: Hh69NoticeClass[];
  cohortId: string;
  disabled: boolean;
  groups: { id: string; label: string }[];
  requestKey: string;
  /** keys only (no names): the counts need nothing more */
  targets: Hh69NoticeTarget[];
}) {
  const [audience, setAudience] = useState<Hh69NoticeAudience>("project");
  const [roundId, setRoundId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const choice = hh69NoticeChoice(audience, roundId, sessionId);
  const count = hh69NoticeCount(targets, classes, choice);
  const ready = Boolean(choice) && count.people > 0;

  return (
    <form action={hh69SendNotice} className="grid gap-4">
      <input name="cohortId" type="hidden" value={cohortId} />
      <input name="requestKey" type="hidden" value={requestKey} />
      <fieldset className="grid gap-2">
        <legend className={fieldLabel}>
          ส่งถึง
          <Hh69Required />
        </legend>
        {AUDIENCES.map((key) => (
          <label className={hh69CheckRow} key={key}>
            <input
              checked={audience === key}
              className={hh69CheckboxClass}
              disabled={disabled || (key === "group" && !groups.length) || (key === "class" && !classes.length)}
              name="audience"
              onChange={() => setAudience(key)}
              type="radio"
              value={key}
            />
            <span>
              {hh69NoticeAudienceNames[key]}
              {key === "class" && !classes.length ? <span className="text-ink-subtle"> (ยังไม่มีคาบ)</span> : null}
            </span>
          </label>
        ))}
      </fieldset>

      {audience === "group" ? (
        <label className="block">
          <span className={fieldLabel}>
            กลุ่ม
            <Hh69Required />
          </span>
          <select className={fieldInput} disabled={disabled} name="roundId" onChange={(event) => setRoundId(event.target.value)} required value={roundId}>
            <option value="">เลือกกลุ่ม</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {audience === "class" ? (
        <label className="block">
          <span className={fieldLabel}>
            คาบเรียน
            <Hh69Required />
          </span>
          <select className={fieldInput} disabled={disabled} name="sessionId" onChange={(event) => setSessionId(event.target.value)} required value={sessionId}>
            <option value="">เลือกคาบ</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} ({item.bookingIds.length} คน)
              </option>
            ))}
          </select>
          <span className={fieldHint}>คาบตั้งแต่สัปดาห์ที่แล้วเป็นต้นไป ที่ยังไม่ถูกยกเลิก</span>
        </label>
      ) : null}

      <label className="block">
        <span className={fieldLabel}>
          หัวข้อ
          <Hh69Required />
        </span>
        <input
          className={fieldInput}
          disabled={disabled}
          maxLength={HH69_NOTICE_SUBJECT_MAX}
          name="subject"
          onChange={(event) => setSubject(event.target.value)}
          placeholder="เช่น เปลี่ยนสนามวันเสาร์นี้"
          required
          value={subject}
        />
        <span className={`${fieldHint} tabular-nums`}>
          {subject.length}/{HH69_NOTICE_SUBJECT_MAX}
        </span>
      </label>
      <label className="block">
        <span className={fieldLabel}>
          ข้อความ
          <Hh69Required />
        </span>
        <textarea
          className={fieldTextarea}
          disabled={disabled}
          maxLength={HH69_NOTICE_BODY_MAX}
          name="body"
          onChange={(event) => setBody(event.target.value)}
          required
          rows={5}
          value={body}
        />
        <span className={`${fieldHint} tabular-nums`}>
          {body.length}/{HH69_NOTICE_BODY_MAX.toLocaleString("en-US")}
        </span>
      </label>

      <div aria-live="polite" className="rounded-lg border border-line bg-canvas p-3" data-testid="notice-count">
        {!choice ? (
          <p className="text-ink-muted">เลือก{audience === "group" ? "กลุ่ม" : "คาบ"}ก่อน จึงจะเห็นว่าใครได้รับ</p>
        ) : count.people === 0 ? (
          <p className="text-ink-muted">ไม่มีผู้เรียนที่จะได้รับประกาศนี้</p>
        ) : (
          <>
            <p className="font-semibold text-ink">
              ได้รับในแอป <span className="tabular-nums">{count.inApp}</span> คน
            </p>
            {count.notLinked ? (
              <p className="mt-1 text-warning">
                ยังไม่ได้จับคู่กับบัญชีสมาชิก <span className="font-semibold tabular-nums">{count.notLinked}</span> คน ต้องโทรแจ้งเอง รายชื่อและเบอร์โทรจะขึ้นหลังกดส่ง
              </p>
            ) : (
              <p className="mt-1 text-ink-muted">ทุกคนได้รับในแอป</p>
            )}
          </>
        )}
      </div>

      {disabled ? <p className="text-sm text-warning">โหมดทดลอง: ส่งจริงไม่ได้</p> : null}
      <SubmitButton className={`${buttonClass("primary")} w-full sm:w-fit`} disabled={disabled || !ready} pendingText="กำลังส่ง...">
        <Send aria-hidden="true" className="size-4" />
        ส่งประกาศ
      </SubmitButton>
    </form>
  );
}
