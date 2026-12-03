import { hh69SaveCohort } from "@/app/admin/half-half-69/actions";
import { Hh69AdminTermsEditor } from "@/components/hh69/admin-terms-editor";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { buttonPrimary, fieldHint, fieldInput, fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { hh69ModeLabels, hh69ToDatetimeLocal } from "@/lib/hh69/admin";
import type { Hh69Cohort, Hh69RegMode } from "@/lib/hh69/types";

const fieldset = "grid gap-4 rounded-lg border border-line p-4";
const legend = "px-1 text-sm font-semibold text-ink";

const modeHints: Record<Hh69RegMode, string> = {
  auto: "เปิดและปิดเองตามเวลาด้านล่าง (เวลาของเซิร์ฟเวอร์)",
  closed: "ปิดรับทันที ไม่สนเวลา",
  open: "เปิดรับทันที ไม่สนเวลา",
};

/** Create (cohort = null) or edit one รุ่น. club_id is set by the server from the staff member's club. */
export function Hh69AdminCohortForm({ cohort, disabled, returnTo }: { cohort: Hh69Cohort | null; disabled: boolean; returnTo: string }) {
  const SaveIcon = appIcons.save;
  const mode = cohort?.mode ?? "auto";

  return (
    <form action={hh69SaveCohort} className="grid gap-5">
      <input name="cohortId" type="hidden" value={cohort?.id ?? ""} />
      <input name="returnTo" type="hidden" value={returnTo} />

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <label className="block">
          <span className={fieldLabel}>
            ชื่อรุ่น
            <Hh69Required />
          </span>
          <input className={fieldInput} defaultValue={cohort?.title ?? ""} disabled={disabled} maxLength={200} name="title" placeholder="เช่น รุ่นที่ 1 ธันวาคม 2569" required />
        </label>
        <label className="block">
          <span className={fieldLabel}>
            จองได้สูงสุดต่อคน
            <Hh69Required />
          </span>
          <span className="relative mt-1.5 block">
            <input
              className={`${fieldInputClass("md", { margin: false })} pr-12 tabular-nums`}
              defaultValue={cohort?.max_per_person ?? 1}
              disabled={disabled}
              inputMode="numeric"
              max={5}
              min={1}
              name="maxPerPerson"
              required
              type="number"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">รอบ</span>
          </span>
          <span className={fieldHint}>1–5 รอบต่อรหัสพนักงาน</span>
        </label>
      </div>

      <fieldset className={fieldset}>
        <legend className={legend}>ช่วงเปิดรับสมัคร</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(hh69ModeLabels) as Hh69RegMode[]).map((key) => (
            <label className={hh69CheckRow} key={key}>
              <input className={hh69CheckboxClass} defaultChecked={mode === key} disabled={disabled} name="mode" required type="radio" value={key} />
              <span>
                <span className="block">{hh69ModeLabels[key]}</span>
                <span className="block text-xs font-normal text-ink-subtle">{modeHints[key]}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={fieldLabel}>เปิดรับ</span>
            <input className={fieldInput} defaultValue={hh69ToDatetimeLocal(cohort?.open_at)} disabled={disabled} name="openAt" step={60} type="datetime-local" />
            <span className={fieldHint}>เวลาประเทศไทย · เว้นว่าง = เปิดทันทีเมื่อเผยแพร่</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>ปิดรับ</span>
            <input className={fieldInput} defaultValue={hh69ToDatetimeLocal(cohort?.close_at)} disabled={disabled} name="closeAt" step={60} type="datetime-local" />
            <span className={fieldHint}>เวลาประเทศไทย · เว้นว่าง = ไม่ปิดเอง</span>
          </label>
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>ข้อกำหนด</legend>
        <Hh69AdminTermsEditor defaultValue={cohort?.terms_md ?? ""} disabled={disabled} version={cohort ? cohort.terms_version : null} />
        <label className={hh69CheckRow}>
          <input className={hh69CheckboxClass} defaultChecked={cohort?.must_scroll ?? true} disabled={disabled} name="mustScroll" type="checkbox" />
          <span>ต้องเลื่อนอ่านข้อกำหนดจนจบก่อนกด &quot;รับทราบ&quot;</span>
        </label>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>ข้อมูลที่ผู้สมัครต้องกรอก</legend>
        <p className="-mt-1 text-sm text-ink-muted">ชื่อ นามสกุล รหัสพนักงาน และเบอร์โทรศัพท์ ต้องกรอกเสมอ</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className={hh69CheckRow}>
            <input className={hh69CheckboxClass} defaultChecked={cohort?.require_nickname ?? true} disabled={disabled} name="requireNickname" type="checkbox" />
            <span>ชื่อเล่น</span>
          </label>
          <label className={hh69CheckRow}>
            <input className={hh69CheckboxClass} defaultChecked={cohort?.require_member_no ?? true} disabled={disabled} name="requireMemberNo" type="checkbox" />
            <span>หมายเลขสมาชิก</span>
          </label>
          <label className={hh69CheckRow}>
            <input className={hh69CheckboxClass} defaultChecked={cohort?.require_line_id ?? false} disabled={disabled} name="requireLineId" type="checkbox" />
            <span>LINE ID</span>
          </label>
        </div>
        <label className={hh69CheckRow}>
          <input className={hh69CheckboxClass} defaultChecked={cohort?.require_roster ?? false} disabled={disabled} name="requireRoster" type="checkbox" />
          <span>
            <span className="block">เทียบรหัสพนักงาน + หมายเลขสมาชิกกับฐานสมาชิกสมาคม</span>
            <span className="block text-xs font-normal text-ink-subtle">
              รับเฉพาะคนที่รหัสพนักงานและหมายเลขสมาชิกตรงกับฐานสมาชิกสมาคมที่นำเข้าไว้ (เปิดแล้วต้องกรอกหมายเลขสมาชิกเสมอ)
            </span>
          </span>
        </label>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <label className="block">
            <span className={fieldLabel}>ลิงก์ค้นหาหมายเลขสมาชิก</span>
            <input
              className={fieldInput}
              defaultValue={cohort?.member_lookup_url ?? ""}
              disabled={disabled}
              inputMode="url"
              name="memberLookupUrl"
              pattern="https://.+"
              placeholder="https://"
              title="ต้องขึ้นต้นด้วย https://"
              type="url"
            />
            <span className={fieldHint}>ต้องขึ้นต้นด้วย https:// · เว้นว่างได้</span>
          </label>
          <label className="block">
            <span className={fieldLabel}>ข้อความบนลิงก์</span>
            <input className={fieldInput} defaultValue={cohort?.member_lookup_label ?? "ค้นหาหมายเลขสมาชิก"} disabled={disabled} maxLength={80} name="memberLookupLabel" />
          </label>
        </div>
      </fieldset>

      <label className={hh69CheckRow}>
        <input className={hh69CheckboxClass} defaultChecked={cohort?.is_published ?? false} disabled={disabled} name="isPublished" type="checkbox" />
        <span>
          <span className="block">เผยแพร่</span>
          <span className="block text-xs font-normal text-ink-subtle">เปิดแล้วคนที่มีลิงก์จะเห็นรุ่นนี้ การรับสมัครเป็นไปตามช่วงเปิดรับด้านบน</span>
        </span>
      </label>

      <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        {cohort ? "บันทึกรุ่น" : "สร้างรุ่น"}
      </button>
    </form>
  );
}
