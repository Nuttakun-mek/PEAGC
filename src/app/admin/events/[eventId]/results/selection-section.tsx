import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { StatusBanner } from "@/components/status-banner";
import { SubmitButton } from "@/components/submit-button";
import { MoreSettings } from "@/components/ui/more-settings";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, card } from "@/components/ui/styles";
import { formatThaiDateTime } from "@/lib/display";
import type { AdminEvent } from "@/lib/events/admin-event";
import { rankedOn } from "@/lib/events/results-format";
import { selectionChecks } from "@/lib/events/selection";
import type { SelectionData } from "@/lib/events/selection-load";
import { appIcons } from "@/lib/icons";

import { closeSelection, hideSelection, publishSelection } from "./actions";
import { PlacesForm } from "./places-form";
import { SelectionBoard } from "./selection-board";

const MembersIcon = appIcons.members;

const heading = (
  <h2 className="flex items-center gap-2 text-h2 font-semibold text-ink">
    <MembersIcon className="size-5 text-ink-subtle" aria-hidden="true" /> คัดเลือกตัวนักกีฬา
  </h2>
);

/** Choosing the team from the ranking: how many places, who gets them, and announcing the list. */
export function SelectionSection({ canEdit, data, event, told }: { canEdit: boolean; data: SelectionData; event: AdminEvent; told: number }) {
  const places = <PlacesForm divisions={event.divisions} enabled={event.selectionEnabled} eventId={event.id} slots={event.selectionSlots} />;

  if (!event.selectionEnabled) {
    if (!canEdit) return null;
    return (
      <section className={`${card} mt-6 grid scroll-mt-20 gap-3`} id="selection">
        {heading}
        <p className="text-sm text-ink-muted">ใช้เมื่อรายการนี้คัดคนไปแข่งต่อ ระบบเสนอตัวจริงและตัวสำรองตามอันดับ กรรมการแก้ได้ทุกคนก่อนประกาศ</p>
        <MoreSettings hint="ใส่จำนวนตัวจริงและตัวสำรอง" title="เริ่มคัดเลือก">{places}</MoreSettings>
      </section>
    );
  }

  const { divisions, saved } = data;
  const publishedAt = event.selectionPublishedAt;
  const choices = Object.fromEntries([...saved].map(([id, choice]) => [id, choice.result]));
  const count = (result: string) => [...saved.values()].filter((choice) => choice.result === result).length;
  // Whoever was changed after the list went out has not been told yet.
  const changedSince = Boolean(publishedAt && data.lastDecidedAt && new Date(data.lastDecidedAt) > new Date(publishedAt));
  const eventIdField = <input name="eventId" type="hidden" value={event.id} />;

  return (
    <section className={`${card} group/selection mt-6 grid scroll-mt-20 gap-5`} id="selection">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading}
        <StatusBadge tone={publishedAt ? "success" : "neutral"}>{publishedAt ? "ประกาศแล้ว" : "ยังไม่ประกาศ"}</StatusBadge>
      </div>

      {canEdit ? (
        <MoreSettings
          hint={Object.entries(event.selectionSlots).map(([division, slot]) => `${division ? `${division} ` : ""}ตัวจริง ${slot.main} สำรอง ${slot.reserve}`).join(" · ")}
          title="จำนวนที่คัด"
        >
          {places}
          <form action={closeSelection} className="border-t border-line pt-4">
            {eventIdField}
            <ConfirmSubmitButton
              className={buttonClass("danger", "sm")}
              confirmLabel="ปิดการคัดเลือก"
              message={publishedAt ? "ผลที่ประกาศไว้จะหายจากหน้าผลและหน้าของผู้สมัคร รายชื่อที่บันทึกไว้ยังอยู่" : "รายชื่อที่บันทึกไว้ยังอยู่ เปิดใหม่ได้ภายหลัง"}
              title="ปิดการคัดเลือก"
            >
              รายการนี้ไม่มีการคัดเลือก
            </ConfirmSubmitButton>
          </form>
        </MoreSettings>
      ) : null}

      {data.withdrawn.length ? (
        <StatusBanner tone="warning">{data.withdrawn.join(", ")} ไม่ได้อยู่ในกิจกรรมแล้ว ระบบจะนำออกจากรายชื่อเมื่อบันทึกหรือประกาศ</StatusBanner>
      ) : null}

      <SelectionBoard
        divisions={divisions}
        eventId={event.id}
        key={`${data.lastDecidedAt}${JSON.stringify(event.selectionSlots)}`}
        readOnly={!canEdit}
        requireClubMember={event.requireClubMember}
        saved={Object.fromEntries(saved)}
        scoreLabel={rankedOn[data.scoring.rules?.format ?? "stroke_gross"].label}
      />

      {canEdit ? (
        <div className="grid scroll-mt-20 gap-4 border-t border-line pt-5" id="announce">
          <h3 className="text-h3 font-semibold text-ink">{publishedAt ? "ผลที่ประกาศแล้ว" : "ประกาศผลคัดเลือก"}</h3>
          <p className="hidden text-sm font-medium text-warning group-has-[[data-unsaved]]/selection:block">บันทึกรายชื่อด้านบนก่อน แล้วจึงประกาศ</p>
          <div className="grid gap-4 group-has-[[data-unsaved]]/selection:hidden">
            <ul className="grid gap-1.5 text-sm">
              {selectionChecks({ choices, divisions, requireClubMember: event.requireClubMember, results: data.results }).map((check) => (
                <li className={`flex items-start gap-2 ${check.ok ? "text-ink-muted" : "font-medium text-warning"}`} data-check={check.key} key={check.key}>
                  {check.ok ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" /> : <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
                  <span>
                    <span className="sr-only">{check.ok ? "เรียบร้อย: " : "ควรดู: "}</span>
                    {check.text}
                  </span>
                </li>
              ))}
            </ul>
            {publishedAt ? (
              <>
                <p className="text-sm text-ink-muted">
                  ประกาศเมื่อ {formatThaiDateTime(publishedAt)} · แจ้งสมาชิกแล้ว <span className="tabular-nums">{told}</span> คน · แก้รายชื่อแล้วบันทึก หน้าผลเปลี่ยนตามทันที
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {changedSince ? (
                    <form action={publishSelection}>
                      {eventIdField}
                      <SubmitButton className={`${buttonClass("primary")} w-full`} pendingText="กำลังแจ้ง...">แจ้งสมาชิกที่ผลเปลี่ยน</SubmitButton>
                    </form>
                  ) : null}
                  <form action={hideSelection}>
                    {eventIdField}
                    <ConfirmSubmitButton
                      className={`${buttonClass("danger")} w-full`}
                      confirmLabel="ซ่อนผล"
                      message="รายชื่อจะหายจากหน้าผลและหน้าของผู้สมัครจนกว่าจะประกาศอีกครั้ง คนที่ได้รับแจ้งเตือนไปแล้วยังเห็นข้อความเดิม"
                      title="ซ่อนผลคัดเลือก"
                    >
                      ซ่อนผลคัดเลือก
                    </ConfirmSubmitButton>
                  </form>
                </div>
              </>
            ) : (
              <form action={publishSelection}>
                {eventIdField}
                <ConfirmSubmitButton
                  className={`${buttonClass("primary")} w-full sm:w-auto`}
                  confirmLabel="ประกาศ"
                  message={`ตัวจริง ${count("selected")} คน ตัวสำรอง ${count("reserve")} คน ทุกคนที่มีลิงก์จะเห็นรายชื่อ และสมาชิกได้รับแจ้งผลของตัวเอง`}
                  title="ประกาศผลคัดเลือก"
                  tone="primary"
                >
                  ประกาศผลคัดเลือก
                </ConfirmSubmitButton>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
