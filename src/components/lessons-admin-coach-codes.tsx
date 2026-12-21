import { ChevronDown } from "lucide-react";

import { deleteCoachType, saveCoachCodePrefix, saveCoachType } from "@/app/admin/lessons/catalog-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Required, cardFlat } from "@/components/lessons-admin-fields";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { type CoachCodeBook, type CoachType, coachCode } from "@/lib/lessons/coach-code";

function TypeFields({ disabled, type }: { disabled: boolean; type?: CoachType }) {
  return (
    <>
      <label className="block">
        <span className={fieldLabel}>ตัวอักษร<Required /></span>
        <input
          autoCapitalize="characters"
          autoComplete="off"
          className={`${fieldInput} uppercase`}
          defaultValue={type?.code}
          disabled={disabled}
          maxLength={11}
          name="code"
          pattern="[A-Za-z]{1,5}(\/[A-Za-z]{1,5})?"
          required
          title="ตัวอักษรอังกฤษ 1–5 ตัว หรือสองชุดคั่นด้วย / เช่น TP/GI"
        />
      </label>
      <label className="block min-w-0">
        <span className={fieldLabel}>ชื่อประเภท<Required /></span>
        <input className={fieldInput} defaultValue={type?.name} disabled={disabled} maxLength={80} name="name" required />
      </label>
    </>
  );
}

/** "รูปแบบรหัสผู้สอน": the club's prefix and the instructor types, folded under the instructor list. */
export function LessonsAdminCoachCodes({ book, disabled, listedCoachIds }: { book: CoachCodeBook; disabled: boolean; /** not archived */ listedCoachIds: string[] }) {
  const SaveIcon = appIcons.save;
  const AddIcon = appIcons.add;
  const listed = new Set(listedCoachIds);
  const typeGrid = "grid grid-cols-[7rem_minmax(0,1fr)] items-end gap-3 @lg:grid-cols-[7rem_minmax(0,1fr)_auto]";
  const typeButton = `${buttonClass("secondary")} col-span-2 @lg:col-span-1`;
  return (
    <details className={`group/codes mt-4 scroll-mt-24 ${cardFlat}`} id="instructor-codes">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          รูปแบบรหัสผู้สอน <span className="font-normal text-ink-subtle">เช่น {coachCode(book.prefix, book.types[0]?.code ?? "TP/GI", 1)}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-subtle transition group-open/codes:rotate-180" aria-hidden="true" />
      </summary>
      <div className="@container grid gap-5 border-t border-line px-5 py-4">
        <p className="text-sm font-medium text-warning">เปลี่ยนคำนำหน้าหรือตัวอักษรแล้ว รหัสผู้สอนที่แสดงทุกที่จะเปลี่ยนตามทันที เลขที่ของแต่ละคนคงเดิม</p>

        <form action={saveCoachCodePrefix} className="flex flex-wrap items-end gap-3">
          <label className="block w-44">
            <span className={fieldLabel}>คำนำหน้า<Required /></span>
            <input
              aria-describedby="code-prefix-hint"
              autoCapitalize="characters"
              autoComplete="off"
              className={`${fieldInput} uppercase`}
              defaultValue={book.prefix}
              disabled={disabled}
              maxLength={10}
              name="prefix"
              pattern="[A-Za-z0-9]{2,10}"
              required
              title="ตัวอักษรอังกฤษหรือตัวเลข 2–10 ตัว"
            />
          </label>
          <button className={buttonClass("secondary")} disabled={disabled} type="submit">
            <SaveIcon className="size-4" aria-hidden="true" />
            บันทึกคำนำหน้า
          </button>
          <span className="w-full text-xs text-ink-subtle" id="code-prefix-hint">
            ตัวอักษรอังกฤษหรือตัวเลข 2–10 ตัว
          </span>
        </form>

        <div>
          <h3 className="text-sm font-semibold text-ink">ประเภทผู้สอน</h3>
          <p className="text-xs text-ink-subtle">ตัวอักษรอังกฤษ 1–5 ตัว หรือสองชุดคั่นด้วย / เช่น TP/GI ห้ามซ้ำกัน</p>
          <ul className="mt-2 grid gap-3">
            {book.types.map((type) => {
              const users = book.rows.filter((row) => row.type_id === type.id);
              const archived = users.filter((row) => !listed.has(row.coach_id)).length;
              return (
                <li className="grid gap-3 rounded-lg border border-line p-4" key={type.id}>
                  <form action={saveCoachType} aria-label={`แก้ไขประเภท ${type.code}`} className={typeGrid}>
                    <input name="typeId" type="hidden" value={type.id} />
                    <TypeFields disabled={disabled} type={type} />
                    <button aria-label={`บันทึกประเภท ${type.code}`} className={typeButton} disabled={disabled} type="submit">
                      <SaveIcon className="size-4" aria-hidden="true" />
                      บันทึก
                    </button>
                  </form>
                  {users.length ? (
                    <p className="text-sm text-ink-muted">
                      มีผู้สอนใช้อยู่ {users.length} คน{archived ? ` (เก็บถาวรแล้ว ${archived} คน)` : ""} จึงลบไม่ได้
                    </p>
                  ) : (
                    <form action={deleteCoachType} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <input name="typeId" type="hidden" value={type.id} />
                      <p className="min-w-0 flex-1 text-sm text-ink-muted">ยังไม่มีผู้สอนใช้ ลบได้</p>
                      <ConfirmSubmitButton aria-label={`ลบประเภท ${type.code}`} className={buttonClass("danger", "sm")} confirmLabel="ลบ" disabled={disabled} message={`ลบประเภท ${type.code} (${type.name})?`}>
                        ลบ
                      </ConfirmSubmitButton>
                    </form>
                  )}
                </li>
              );
            })}
            <li className="rounded-lg border border-dashed border-line p-4">
              <form action={saveCoachType} aria-label="เพิ่มประเภทผู้สอน" className={typeGrid}>
                <TypeFields disabled={disabled} />
                <button className={typeButton} disabled={disabled} type="submit">
                  <AddIcon className="size-4" aria-hidden="true" />
                  เพิ่มประเภท
                </button>
              </form>
            </li>
          </ul>
        </div>
      </div>
    </details>
  );
}
