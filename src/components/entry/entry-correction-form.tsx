"use client";

import { useState } from "react";
import { flushSync } from "react-dom";

import { correctEntry } from "@/app/apply/entry/[token]/actions";
import { buttonClass } from "@/components/ui/styles";
import { entryFieldsProblem, settleField } from "@/lib/entries/answer";
import { type EntryValues, checkEntryValues, entryFieldId, readEntryValues } from "@/lib/entries/input";

import { type EntryFieldsEvent, EntryPersonFields, memberIdentity } from "./entry-person-fields";
import { focusField } from "./focus-field";
import { ProblemNotice } from "./problem-notice";
import { useEntryAction } from "./use-entry-action";

/** The fields of an entry that staff sent back, as they were sent, to correct and send again. */
export function EntryCorrectionForm({
  event,
  linked,
  token,
  values: sent,
}: {
  event: EntryFieldsEvent;
  /** Belongs to a member: code and name follow the club's record. */
  linked: boolean;
  token: string;
  values: EntryValues;
}) {
  const [values, setValues] = useState(sent);
  const { pending, problem, send, setProblem } = useEntryAction((data: FormData) => correctEntry(token, data));

  function submit(press: React.FormEvent<HTMLFormElement>) {
    press.preventDefault();
    if (pending) return;
    const data = new FormData(press.currentTarget);
    const wrong = entryFieldsProblem(checkEntryValues(readEntryValues(data), event));
    if (!wrong) return send(data);
    flushSync(() => setProblem(wrong));
    focusField(entryFieldId(Object.keys(wrong.errors ?? {})[0]));
  }

  return (
    <form className="mt-2 grid gap-5" method="post" noValidate onSubmit={submit}>
      <EntryPersonFields
        errors={problem?.errors ?? {}}
        event={event}
        locked={linked ? memberIdentity : []}
        lockedNote="ถ้าต้องแก้รหัสหรือชื่อ ติดต่อเจ้าหน้าที่ชมรม"
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          setProblem((current) => settleField(current, field));
        }}
        values={values}
      />
      <div>
        <ProblemNotice problem={problem} />
        <button aria-busy={pending || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} disabled={pending} type="submit">
          {pending ? "กำลังส่ง…" : "ส่งใบสมัครที่แก้ไขแล้ว"}
        </button>
      </div>
    </form>
  );
}
