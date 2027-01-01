import Link from "next/link";

import { MemberSection } from "@/components/member-section";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass } from "@/components/ui/styles";
import { selectionLabels, selectionTones } from "@/lib/entries/labels";
import { type EntrantResult, loadEntrantResult } from "@/lib/events/results";
import { appIcons } from "@/lib/icons";

function selectionSentence({ position, result }: NonNullable<EntrantResult["selection"]>) {
  if (result === "selected") return "ยินดีด้วย คุณผ่านการคัดเลือกเป็นตัวจริง";
  if (result === "reserve") return `คุณอยู่ในรายชื่อตัวสำรอง${position ? ` ลำดับที่ ${position}` : ""}`;
  return "ครั้งนี้คุณยังไม่ผ่านการคัดเลือก ขอบคุณที่ร่วมแข่งขัน";
}

/** The entrant's own result once it is announced: whether they were selected, their place and score. */
export async function EntryResultSection({ registrationId }: { registrationId: string }) {
  const own = await loadEntrantResult(registrationId);
  if (!own) return null;
  const { resultsPath, selection, standing } = own;

  return (
    <MemberSection icon={appIcons.results} id="result" title="ผลของคุณ">
      <div className="grid gap-4">
        {selection ? (
          <div>
            <StatusBadge tone={selectionTones[selection.result]}>{selectionLabels[selection.result]}</StatusBadge>
            <p className="mt-2 text-base text-ink">{selectionSentence(selection)}</p>
            {selection.mustJoin ? <p className="mt-1 text-base text-warning">ผู้ได้รับเลือกต้องเป็นสมาชิกชมรม สมัครสมาชิกเพื่อยืนยันสิทธิ์</p> : null}
            {selection.note ? <p className="mt-2 rounded-lg bg-canvas px-4 py-3 text-base text-ink-muted">{selection.note}</p> : null}
          </div>
        ) : null}
        {standing ? (
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <div>
              <dt className="text-sm text-ink-subtle">อันดับ{standing.group ? ` ${standing.group}` : ""}</dt>
              <dd className="text-base text-ink">
                <span className="text-h2 font-semibold tabular-nums">{standing.rank}</span> จาก <span className="tabular-nums">{standing.of}</span> คน
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-subtle">{standing.label}</dt>
              <dd className="text-h2 font-semibold tabular-nums text-ink">{standing.score}</dd>
            </div>
          </dl>
        ) : null}
        {resultsPath ? (
          <Link className={`${buttonClass("secondary")} w-full sm:w-fit`} href={resultsPath}>
            ดูผลทั้งหมด
          </Link>
        ) : null}
      </div>
    </MemberSection>
  );
}
