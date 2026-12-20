import { hh69SaveCohort } from "@/app/admin/enroll/actions";
import { Hh69SessionCountField, Hh69SlugField } from "@/components/hh69/admin-cohort-fields";
import { Hh69AdminTermsEditor } from "@/components/hh69/admin-terms-editor";
import { Hh69Required, hh69CheckRow, hh69CheckboxClass } from "@/components/hh69/admin-ui";
import { Hh69RegistrationWindow, Hh69SkipDatesField } from "@/components/hh69/admin-when";
import { MoreSettings } from "@/components/ui/more-settings";
import { buttonPrimary, fieldHint, fieldInput, fieldInputClass, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";
import { hh69ModeLabels, hh69ToDatetimeLocal } from "@/lib/hh69/admin";
import { HH69_MAX_SKIP_DATES, hh69Schedule } from "@/lib/hh69/series";
import type { Hh69Cohort, Hh69RegMode, Hh69Settings } from "@/lib/hh69/types";

const fieldset = "grid gap-4 rounded-lg border border-line p-4";
const legend = "px-1 text-sm font-semibold text-ink";

const modeHints: Record<Hh69RegMode, string> = {
  auto: "เปิดและปิดเองตามเวลาด้านล่าง (เวลาของเซิร์ฟเวอร์)",
  closed: "ปิดรับทันที ไม่สนเวลา",
  open: "เปิดรับทันที ไม่สนเวลา",
};

/**
 * Create (cohort = null) or edit one โครงการ: its name and link, how many sessions the course runs,
 * the no-class days, the registration window, the terms, the applicant fields and the text of its
 * sign-up page. Everything here belongs to this project only. club_id is set by the server from the
 * staff member's club. `pageDefaults` fills the page text of a new project (from the latest one).
 */
export function Hh69AdminCohortForm({
  cohort,
  disabled,
  origin,
  pageDefaults,
  returnTo,
}: {
  cohort: Hh69Cohort | null;
  disabled: boolean;
  origin: string;
  pageDefaults?: Hh69Settings;
  returnTo: string;
}) {
  const SaveIcon = appIcons.save;
  const mode = cohort?.mode ?? "auto";
  const schedule = hh69Schedule(cohort);

  return (
    <form action={hh69SaveCohort} className="grid gap-5">
      <input name="cohortId" type="hidden" value={cohort?.id ?? ""} />
      <input name="returnTo" type="hidden" value={returnTo} />

      <fieldset className={fieldset}>
        <legend className={legend}>โครงการและลิงก์สมัคร</legend>
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="block">
            <span className={fieldLabel}>
              ชื่อโครงการ
              <Hh69Required />
            </span>
            <input className={fieldInput} defaultValue={cohort?.title ?? ""} disabled={disabled} maxLength={200} name="title" placeholder="เช่น โครงการกอล์ฟคนละครึ่ง ปี 2570" required />
            <span className={fieldHint}>แสดงบนหน้าสมัคร</span>
          </label>
          <Hh69SlugField defaultValue={cohort?.slug ?? ""} disabled={disabled} origin={origin} />
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>คอร์สเรียน</legend>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Hh69SessionCountField defaultValue={schedule.session_count} disabled={disabled} />
          <label className="block">
            <span className={fieldLabel}>
              สมัครได้คนละกี่กลุ่ม
              <Hh69Required />
            </span>
            <span className="relative mt-1.5 block w-40">
              <input
                className={`${fieldInputClass("md", { margin: false })} max-w-none pr-14 tabular-nums`}
                defaultValue={cohort?.max_per_person ?? 1}
                disabled={disabled}
                inputMode="numeric"
                max={5}
                min={1}
                name="maxPerPerson"
                required
                type="number"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-subtle">กลุ่ม</span>
            </span>
            <span className={fieldHint}>ปกติ 1 กลุ่ม (1 กลุ่ม = เรียนครบคอร์สหนึ่งชุด) · สูงสุด 5</span>
          </label>
        </div>
        <Hh69SkipDatesField defaultDates={schedule.skip_dates} disabled={disabled} max={HH69_MAX_SKIP_DATES} />
        {cohort ? (
          <p className="text-sm text-ink-muted">เปลี่ยนจำนวนครั้งหรือวันงดเรียนหลังมีคนสมัครแล้ว วันเรียนของทุกกลุ่มจะเปลี่ยนตาม ควรแจ้งผู้เรียนด้วย</p>
        ) : null}
      </fieldset>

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
        <Hh69RegistrationWindow closeAt={hh69ToDatetimeLocal(cohort?.close_at)} disabled={disabled} openAt={hh69ToDatetimeLocal(cohort?.open_at)} />
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>ข้อกำหนด</legend>
        <Hh69AdminTermsEditor defaultValue={cohort?.terms_md ?? ""} disabled={disabled} version={cohort ? cohort.terms_version : null} />
        <label className={hh69CheckRow}>
          <input className={hh69CheckboxClass} defaultChecked={cohort?.must_scroll ?? true} disabled={disabled} name="mustScroll" type="checkbox" />
          <span>ต้องเลื่อนอ่านข้อกำหนดจนจบก่อนกด &quot;รับทราบ&quot;</span>
        </label>
      </fieldset>

      <MoreSettings hint="ข้อมูลที่ต้องกรอก ข้อความหน้าสมัคร โครงการทดสอบ">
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

        <fieldset className={fieldset}>
          <legend className={legend}>ข้อความบนหน้าสมัคร</legend>
          <div className="grid gap-4 lg:grid-cols-2">
            <label className="block">
              <span className={fieldLabel}>
                ชื่อหน้า
                <Hh69Required />
              </span>
              <input className={fieldInput} defaultValue={cohort?.page_title ?? pageDefaults?.page_title ?? ""} disabled={disabled} maxLength={200} name="pageTitle" required />
              <span className={fieldHint}>หัวข้อใหญ่บนสุดของหน้าสมัคร และชื่อที่ขึ้นตอนแชร์ลิงก์ใน LINE</span>
            </label>
            <label className="block">
              <span className={fieldLabel}>ข้อความติดต่อ</span>
              <textarea className={fieldTextarea} defaultValue={cohort?.contact_text ?? pageDefaults?.contact_text ?? ""} disabled={disabled} maxLength={1000} name="contactText" rows={3} />
              <span className={fieldHint}>แสดงท้ายหน้าสมัคร เช่น ชื่อและเบอร์โทรผู้ประสานงาน · เว้นว่างได้</span>
            </label>
          </div>
        </fieldset>

        <label className={hh69CheckRow}>
          <input className={hh69CheckboxClass} defaultChecked={cohort?.is_test ?? false} disabled={disabled} name="isTest" type="checkbox" />
          <span>
            <span className="block">โครงการทดสอบ</span>
            <span className="block text-xs font-normal text-ink-subtle">
              ใช้ลองสมัครเสมือนจริงผ่านลิงก์ของโครงการนี้ ลิงก์หลัก /enroll จะไม่พาคนมาที่นี่ หน้าสมัครมีป้ายบอกว่าเป็นการทดสอบ และลบได้ทั้งโครงการพร้อมการสมัครทดสอบ
            </span>
          </span>
        </label>
      </MoreSettings>

      <label className={hh69CheckRow}>
        <input className={hh69CheckboxClass} defaultChecked={cohort?.is_published ?? false} disabled={disabled} name="isPublished" type="checkbox" />
        <span>
          <span className="block">เผยแพร่</span>
          <span className="block text-xs font-normal text-ink-subtle">เปิดแล้วคนที่มีลิงก์จะเห็นโครงการนี้ การรับสมัครเป็นไปตามช่วงเปิดรับด้านบน</span>
        </span>
      </label>

      <button className={`${buttonPrimary} w-full sm:w-fit`} disabled={disabled} type="submit">
        <SaveIcon className="size-4" aria-hidden="true" />
        {cohort ? "บันทึกโครงการ" : "สร้างโครงการ"}
      </button>
    </form>
  );
}
