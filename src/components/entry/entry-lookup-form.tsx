"use client";

import { Search } from "lucide-react";
import { useState } from "react";

import { findEntry } from "@/app/apply/actions";
import { hh69ParseJson, useHh69Stored } from "@/components/hh69/public-storage";
import { buttonClass, fieldHint, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { ENTRY_LAST_KEY } from "@/lib/entries/form-steps";

import { ProblemNotice } from "./problem-notice";
import { useEntryAction } from "./use-entry-action";

/** Number and phone. The number of the entry this browser sent last is filled in already. */
export function EntryLookupForm() {
  const last = hh69ParseJson<{ ref?: string }>(useHh69Stored(ENTRY_LAST_KEY));
  const [ref, setRef] = useState<string | null>(null);
  const { pending, problem, send } = useEntryAction(findEntry);

  return (
    <form
      className="mt-5 grid gap-4"
      method="post"
      onSubmit={(press) => {
        press.preventDefault();
        if (!pending) send(new FormData(press.currentTarget));
      }}
    >
      <div>
        <label className={fieldLabel} htmlFor="entry-ref">
          เลขที่ใบสมัคร
        </label>
        <input
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          className={`${fieldInputClass("lg")} uppercase tracking-wide tabular-nums`}
          id="entry-ref"
          maxLength={20}
          name="ref"
          onChange={(change) => setRef(change.target.value)}
          required
          spellCheck={false}
          value={ref ?? last?.ref ?? ""}
        />
        <span className={fieldHint}>ตัวเลขและตัวอักษรอังกฤษ 6 ตัว อยู่ด้านบนของหน้าใบสมัคร</span>
      </div>
      <div>
        <label className={fieldLabel} htmlFor="entry-phone">
          เบอร์โทร
        </label>
        <input autoComplete="tel-national" className={fieldInputClass("lg")} id="entry-phone" inputMode="tel" maxLength={20} name="phone" required type="tel" />
      </div>
      <div>
        <ProblemNotice problem={problem} />
        <button aria-busy={pending || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-auto`} disabled={pending} type="submit">
          <Search aria-hidden="true" className="size-5" />
          {pending ? "กำลังค้นหา…" : "ดูใบสมัคร"}
        </button>
      </div>
      <p className="text-sm text-ink-muted">ไม่มีเลขที่ใบสมัคร ติดต่อเจ้าหน้าที่ชมรม แจ้งชื่อและรหัสพนักงาน</p>
    </form>
  );
}
