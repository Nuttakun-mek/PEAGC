"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { flushSync } from "react-dom";

import { type EntryFormAnswer, addEntry, editEntry } from "@/app/admin/events/[eventId]/entries/actions";
import { type EntryFieldsEvent, EntryPersonFields, memberIdentity } from "@/components/entry/entry-person-fields";
import { focusField } from "@/components/entry/focus-field";
import { ProblemNotice } from "@/components/entry/problem-notice";
import { buttonClass } from "@/components/ui/styles";
import { type EntryProblem, entryFieldsProblem, entryProblem, settleField } from "@/lib/entries/answer";
import { type EntryValues, checkEntryValues, emptyEntryValues, entryFieldId, readEntryValues } from "@/lib/entries/input";

/**
 * The entrant's own fields, filled in by staff: a new entry (somebody who signed up by phone or on
 * paper), or corrections to one. Only one of these may be open at a time: the fields have fixed ids.
 */
export function EventsEntryForm({
  entry,
  event,
  onCancel,
  onSaved,
}: {
  /** The entry to correct; none = a new one. */
  entry?: { id: string; memberId: string | null; values: EntryValues };
  event: EntryFieldsEvent & { id: string };
  onCancel: () => void;
  onSaved: (answer: Extract<EntryFormAnswer, { ok: true }>) => void;
}) {
  const [values, setValues] = useState(entry?.values ?? emptyEntryValues);
  const [problem, setProblem] = useState<EntryProblem | null>(null);
  const [pending, startTransition] = useTransition();
  // Staff may save corrections while the association number is still missing.
  const rules = { ...event, requireAssociation: !entry && event.requireAssociation };

  function refuse(wrong: EntryProblem) {
    flushSync(() => setProblem(wrong));
    const field = Object.keys(wrong.errors ?? {})[0];
    if (field) focusField(entryFieldId(field));
  }

  function submit(press: React.FormEvent<HTMLFormElement>) {
    press.preventDefault();
    if (pending) return;
    const data = new FormData(press.currentTarget);
    const wrong = entryFieldsProblem(checkEntryValues(readEntryValues(data), rules));
    if (wrong) return refuse(wrong);
    startTransition(async () => {
      try {
        const answer = entry ? await editEntry(event.id, entry.id, data) : await addEntry(event.id, data);
        if (answer.ok) startTransition(() => onSaved(answer));
        else refuse(answer);
      } catch (error) {
        unstable_rethrow(error);
        refuse(entryProblem("entry-network"));
      }
    });
  }

  return (
    <form className="grid gap-5" data-entry-form={entry ? "edit" : "new"} noValidate onSubmit={submit}>
      <EntryPersonFields
        errors={problem?.errors ?? {}}
        event={rules}
        locked={entry?.memberId ? memberIdentity : []}
        lockedNote={
          entry?.memberId ? (
            <>
              เป็นสมาชิกชมรม แก้รหัสหรือชื่อที่{" "}
              <Link className="font-medium text-brand-600 hover:underline" href={`/admin/members/${entry.memberId}`}>
                ข้อมูลสมาชิก
              </Link>
            </>
          ) : null
        }
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          setProblem((current) => settleField(current, field));
        }}
        values={values}
      />
      <div>
        <ProblemNotice problem={problem} />
        <div className="grid gap-2 sm:flex">
          <button aria-busy={pending || undefined} className={buttonClass("primary", "lg")} disabled={pending} type="submit">
            {pending ? "กำลังบันทึก…" : entry ? "บันทึกที่แก้" : "เพิ่มผู้สมัคร"}
          </button>
          <button className={buttonClass("secondary", "lg")} disabled={pending} onClick={onCancel} type="button">
            ไม่บันทึก
          </button>
        </div>
      </div>
    </form>
  );
}
