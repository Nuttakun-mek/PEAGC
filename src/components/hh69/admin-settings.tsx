import { Trash2 } from "lucide-react";

import { hh69DeleteCohort, hh69SaveProjectSettings } from "@/app/admin/enroll/actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Hh69AdminAnonymizeForm } from "@/components/hh69/admin-anonymize-form";
import {
  Hh69CohortCourseFields,
  Hh69CohortNameFields,
  Hh69CohortPageFields,
  Hh69CohortPublishField,
  Hh69CohortSkipDates,
  Hh69CohortTermsFields,
  Hh69CohortWindowFields,
} from "@/components/hh69/admin-cohort-form";
import { Hh69Fold } from "@/components/hh69/admin-fold";
import { Hh69LearnerRulesFields, hh69LearnerRulesSummary } from "@/components/hh69/admin-learner-rules";
import { hh69WindowText } from "@/components/hh69/admin-overview";
import { Hh69SaveBar } from "@/components/hh69/admin-save-bar";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass } from "@/components/ui/styles";
import { learnerRulesMessage, type LoadedLearnerRules } from "@/lib/hh69/learner-rules";
import { hh69Schedule } from "@/lib/hh69/series";
import { type Hh69Cohort, hh69CohortPath } from "@/lib/hh69/types";

function pageSummary(cohort: Hh69Cohort) {
  const asked = [cohort.require_nickname && "ชื่อเล่น", cohort.require_member_no && "หมายเลขสมาชิก", cohort.require_line_id && "LINE ID"].filter(Boolean);
  return [
    asked.length ? `ถามเพิ่ม: ${asked.join(" ")}` : "ถามเฉพาะข้อมูลที่ต้องกรอกเสมอ",
    cohort.require_roster ? "เทียบฐานสมาชิกสมาคม" : null,
    cohort.is_test ? "โครงการทดสอบ" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * ตั้งค่า tab of one project: headed sections that fold, one form and one save for the project and
 * its learner rules (a bar that stays at the bottom of the screen), then the PDPA clean-up and the
 * delete, which have forms of their own. A section opens from a link ending in its id
 * (#course, #window, #terms, #page, #learner-rules, #pdpa, #delete). Everything here belongs to
 * this project only.
 */
export function Hh69AdminSettings({
  counts,
  countsFailed,
  disabled,
  learnerRules,
  origin,
  project,
  returnTo,
  status,
}: {
  counts: { remaining: number; total: number };
  countsFailed: boolean;
  disabled: boolean;
  learnerRules: LoadedLearnerRules | null;
  origin: string;
  project: Hh69Cohort;
  returnTo: string;
  status: string | undefined;
}) {
  const schedule = hh69Schedule(project);
  const rulesMessage = learnerRulesMessage(status);

  return (
    <div className="mt-6 grid gap-4">
      {rulesMessage ? (
        <StatusBanner floating tone={rulesMessage.tone}>
          {rulesMessage.text}
        </StatusBanner>
      ) : null}
      <p className="text-sm text-ink-muted">ทุกอย่างในหน้านี้ใช้กับโครงการ &quot;{project.title}&quot; เท่านั้น ไม่กระทบโครงการอื่น แตะหัวข้อเพื่อเปิดดูหรือแก้ไข</p>

      {/* Keyed by what was saved, so every field (and the save bar) starts fresh after each save. */}
      <form action={hh69SaveProjectSettings} className="grid gap-4" key={`${project.id}:${project.updated_at}:${JSON.stringify(learnerRules)}`}>
        <input name="cohortId" type="hidden" value={project.id} />
        <input name="returnTo" type="hidden" value={returnTo} />

        <Hh69Fold
          defaultOpen
          id="course"
          summary={`${hh69CohortPath(project.slug)} · ${schedule.session_count} ครั้ง · สมัครได้คนละ ${project.max_per_person} กลุ่ม${schedule.skip_dates.length ? ` · งดเรียน ${schedule.skip_dates.length} วัน` : ""}`}
          title="ชื่อ ลิงก์ และคอร์สเรียน"
        >
          <Hh69CohortNameFields cohort={project} disabled={disabled} origin={origin} />
          <Hh69CohortCourseFields cohort={project} disabled={disabled} />
          <Hh69CohortSkipDates cohort={project} disabled={disabled} />
        </Hh69Fold>

        <Hh69Fold
          id="window"
          summary={`${hh69WindowText(project)} · ${project.is_published ? "เผยแพร่แล้ว" : "ยังไม่เผยแพร่"}`}
          title="ช่วงรับสมัครและเผยแพร่"
        >
          <Hh69CohortWindowFields cohort={project} disabled={disabled} />
          <Hh69CohortPublishField cohort={project} disabled={disabled} />
        </Hh69Fold>

        <Hh69Fold
          id="terms"
          summary={project.terms_md.trim() ? `ฉบับที่ ${project.terms_version}${project.must_scroll ? " · ต้องเลื่อนอ่านจนจบ" : ""}` : "ยังไม่มีข้อกำหนด"}
          title="ข้อกำหนด"
        >
          <Hh69CohortTermsFields cohort={project} disabled={disabled} />
        </Hh69Fold>

        <Hh69Fold id="page" summary={pageSummary(project)} title="หน้าสมัครและข้อมูลที่ต้องกรอก">
          <Hh69CohortPageFields cohort={project} disabled={disabled} />
        </Hh69Fold>

        {learnerRules ? (
          <Hh69Fold
            defaultOpen={rulesMessage?.tone === "error"}
            id="learner-rules"
            summary={hh69LearnerRulesSummary(learnerRules)}
            title="กติกาสำหรับผู้เรียน"
          >
            <Hh69LearnerRulesFields disabled={disabled} loaded={learnerRules} />
          </Hh69Fold>
        ) : null}

        <Hh69SaveBar disabled={disabled} hint="ปุ่มเดียวบันทึกทุกหัวข้อด้านบน ทั้งโครงการและกติกาสำหรับผู้เรียน" label="บันทึกการตั้งค่า" />
      </form>

      <Hh69Fold
        id="pdpa"
        summary={countsFailed ? "ตรวจจำนวนไม่สำเร็จ" : counts.remaining ? `ยังมีข้อมูลส่วนบุคคล ${counts.remaining} จาก ${counts.total} รายการ` : counts.total ? "ลบครบแล้ว" : "ยังไม่มีการสมัคร"}
        title="ลบข้อมูลส่วนบุคคล"
      >
        <p className="text-sm text-ink-muted">
          เมื่อจบโครงการแล้ว ลบชื่อ นามสกุล ชื่อเล่น รหัสพนักงาน หมายเลขสมาชิก เบอร์โทร และ LINE ID ของผู้สมัครทุกคนใน &quot;{project.title}&quot;
          เหลือเลขที่การจอง เวลาจอง และจำนวนที่นั่งไว้ดูสถิติ กู้คืนไม่ได้ ควร Export Excel ที่หน้าผู้สมัคร (แท็บกลุ่มและผู้เรียน) เก็บไว้ก่อนถ้ายังต้องใช้
        </p>
        <dl className="grid grid-cols-2 gap-3 sm:w-fit sm:grid-cols-[repeat(2,12rem)]">
          <div className="rounded-lg bg-canvas px-4 py-3">
            <dt className="text-sm text-ink-muted">การสมัครทั้งหมด</dt>
            <dd className="text-h2 font-semibold tabular-nums text-ink">{counts.total}</dd>
          </div>
          <div className="rounded-lg bg-canvas px-4 py-3">
            <dt className="text-sm text-ink-muted">ยังมีข้อมูลส่วนบุคคล</dt>
            <dd className="text-h2 font-semibold tabular-nums text-ink">{counts.remaining}</dd>
          </div>
        </dl>
        {counts.remaining > 0 ? (
          <Hh69AdminAnonymizeForm cohortId={project.id} disabled={disabled} remaining={counts.remaining} returnTo={returnTo} title={project.title} />
        ) : (
          <p className="text-sm font-medium text-success">{counts.total ? "ลบข้อมูลส่วนบุคคลของโครงการนี้ครบแล้ว" : "โครงการนี้ยังไม่มีการสมัคร"}</p>
        )}
      </Hh69Fold>

      <Hh69Fold id="delete" title={project.is_test ? "ลบโครงการทดสอบ" : "ลบโครงการ"} tone="danger">
        {project.is_test ? (
          <form action={hh69DeleteCohort} className="grid gap-3 sm:flex sm:items-center sm:justify-between">
            <input name="cohortId" type="hidden" value={project.id} />
            <input name="returnTo" type="hidden" value={returnTo} />
            <p className="text-sm text-ink-muted">
              {countsFailed
                ? "ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนและการสมัครทดสอบทั้งหมด กู้คืนไม่ได้"
                : counts.total
                  ? `ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนและการสมัครทดสอบ ${counts.total} รายการ (รวมที่ยกเลิกแล้ว) กู้คืนไม่ได้`
                  : "ทดสอบเสร็จแล้วลบได้ทั้งโครงการ พร้อมกลุ่มเรียนทั้งหมด (ยังไม่มีการสมัคร) กู้คืนไม่ได้"}
            </p>
            <ConfirmSubmitButton
              className={buttonClass("danger", "md")}
              confirmLabel="ลบโครงการทดสอบ"
              details={
                <p>
                  {project.title}
                  <br />
                  {`ลิงก์ /enroll/${project.slug} จะใช้ไม่ได้ กลุ่มเรียนและการสมัครทุกรายการของโครงการนี้จะถูกลบ`}
                </p>
              }
              disabled={disabled}
              message="ลบโครงการทดสอบนี้พร้อมการสมัครทดสอบทั้งหมด"
              title="ลบโครงการทดสอบ"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              ลบโครงการทดสอบ
            </ConfirmSubmitButton>
          </form>
        ) : countsFailed ? (
          <p className="text-sm text-ink-muted">ตรวจจำนวนการสมัครไม่สำเร็จ ลองโหลดหน้าใหม่</p>
        ) : counts.total ? (
          <p className="text-sm text-ink-muted">
            {`ลบไม่ได้ เพราะมีประวัติการสมัคร ${counts.total} รายการ (รวมที่ยกเลิกแล้ว) ถ้าไม่ใช้แล้วให้เลิกเผยแพร่หรือปิดรับสมัคร และลบข้อมูลส่วนบุคคลที่หัวข้อด้านบนเมื่อจบโครงการ`}
          </p>
        ) : (
          <form action={hh69DeleteCohort} className="grid gap-3 sm:flex sm:items-center sm:justify-between">
            <input name="cohortId" type="hidden" value={project.id} />
            <input name="returnTo" type="hidden" value={returnTo} />
            <p className="text-sm text-ink-muted">โครงการนี้ยังไม่มีคนสมัคร ลบได้ทั้งโครงการพร้อมกลุ่มเรียนทั้งหมด กู้คืนไม่ได้</p>
            <ConfirmSubmitButton
              className={buttonClass("danger", "md")}
              confirmLabel="ลบโครงการ"
              details={
                <p>
                  {project.title}
                  <br />
                  ลิงก์ {`/enroll/${project.slug}`} จะใช้ไม่ได้ และกลุ่มเรียนทั้งหมดของโครงการนี้จะถูกลบ
                </p>
              }
              disabled={disabled}
              message="ลบโครงการนี้"
              title="ลบโครงการ"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              ลบโครงการ
            </ConfirmSubmitButton>
          </form>
        )}
      </Hh69Fold>
    </div>
  );
}
