import { ChevronDown, NotebookPen } from "lucide-react";

import { hh69SaveClassNote } from "@/app/coach/actions";
import { SubmitButton } from "@/components/submit-button";
import { buttonClass, fieldTextarea } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import { CLASS_NOTE_MAX, type ClassNote } from "@/lib/hh69/class-notes";

/** What the instructor wrote: about this class, and the last time before it. */
export function Hh69ClassNoteText({ note }: { note: ClassNote | undefined }) {
  if (!note) return null;
  return (
    <>
      {note.last_note ? (
        <p className="mt-2 whitespace-pre-line text-sm text-ink-muted">
          <span className="font-medium">ครั้งก่อน{note.last_at ? ` ${formatThaiDateShort(note.last_at)}` : ""}:</span> {note.last_note}
        </p>
      ) : null}
      {note.note ? (
        <p className="mt-2 whitespace-pre-line rounded-lg bg-canvas px-3 py-2 text-sm text-ink">
          {note.note}
          <span className="mt-0.5 block text-ink-muted">{note.shown ? "ผู้เรียนเห็นบันทึกนี้" : "ผู้เรียนไม่เห็น"}</span>
        </p>
      ) : null}
    </>
  );
}

/** The instructor's own form under a learner, closed until pressed. */
export function Hh69ClassNoteForm({ disabled, learner, note, returnTo, seatId }: { disabled: boolean; learner: string; note: ClassNote | undefined; returnTo: string; seatId: string }) {
  const saved = Boolean(note?.note);
  return (
    <details className="group/note mt-2">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-600 [&::-webkit-details-marker]:hidden">
        <NotebookPen aria-hidden="true" className="size-4" />
        {saved ? "แก้บันทึก" : "จดบันทึกการสอน"}
        <ChevronDown aria-hidden="true" className="size-4 transition group-open/note:rotate-180" />
      </summary>
      <form action={hh69SaveClassNote} className="grid gap-2 pt-1" key={note?.note ?? ""}>
        <input name="seatId" type="hidden" value={seatId} />
        <input name="returnTo" type="hidden" value={returnTo} />
        <textarea aria-label={`บันทึกการสอน: ${learner}`} className={fieldTextarea} defaultValue={note?.note ?? ""} maxLength={CLASS_NOTE_MAX} name="note" placeholder="เช่น ฝึกจับกริปและวงสวิงครึ่งวง ครั้งหน้าฝึกพัตต์" rows={3} />
        <label className="flex min-h-11 items-center gap-3 text-base text-ink">
          <input className="size-5 shrink-0 accent-brand-600" defaultChecked={Boolean(note?.shown)} name="shown" type="checkbox" />
          ให้ผู้เรียนเห็นบันทึกนี้
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton className={buttonClass("secondary", "md")} disabled={disabled} pendingText="กำลังบันทึก...">
            บันทึก
          </SubmitButton>
          {saved ? <p className="text-sm text-ink-muted">ลบข้อความทั้งหมดแล้วกดบันทึก เพื่อลบบันทึกนี้</p> : null}
        </div>
      </form>
    </details>
  );
}
