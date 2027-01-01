import { Star } from "lucide-react";

import { card } from "@/components/ui/styles";
import { formatThaiDateShort } from "@/lib/display";
import {
  type ClassRatingComment,
  type ClassRatingFigure,
  type RatingLine,
  formatStars,
  ratingPeriodBounds,
  ratingTables,
  sampleRatingComments,
  sampleRatingFigures,
} from "@/lib/hh69/class-ratings";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

const th = "whitespace-nowrap py-2 pr-4 text-left text-xs font-medium text-ink-muted";
const thNum = "whitespace-nowrap py-2 pr-4 text-right text-xs font-medium text-ink-muted";
const td = "min-w-36 py-2.5 pr-4 align-top";
const tdNum = "whitespace-nowrap py-2.5 pr-4 text-right align-top tabular-nums";

function RatingTable({ caption, head, lines }: { caption: string; head: string; lines: RatingLine[] }) {
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="min-w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line">
          <tr>
            <th className={th} scope="col">{head}</th>
            <th className={thNum} scope="col">คะแนนเฉลี่ย</th>
            <th className={thNum} scope="col">จำนวนผู้ให้คะแนน</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {lines.map((line) => (
            <tr key={line.label}>
              <td className={td}>{line.label}</td>
              <td className={`${tdNum} font-semibold`}>
                <span className="inline-flex items-center gap-1">
                  <Star aria-hidden="true" className="size-4 fill-current text-gold-500" />
                  {formatStars(line.average)}
                </span>
              </td>
              <td className={tdNum}>{line.ratings.toLocaleString("th-TH")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * "คะแนนคาบเรียนจากผู้เรียน" on the reports page: averages per instructor and per project of the
 * classes in the period, and the latest comments. Learners' names are never read; the RPCs answer
 * only staff of the club (instructors get nothing).
 */
export async function ReportsClassRatings({ bypass, clubId, from, to }: { bypass: boolean; clubId: string | null; from: string; to: string }) {
  let figures: ClassRatingFigure[] = [];
  let comments: ClassRatingComment[] = [];
  if (bypass) {
    figures = sampleRatingFigures;
    comments = sampleRatingComments;
  } else if (clubId) {
    const supabase = await createClient();
    const { fromAt, toAt } = ratingPeriodBounds(from, to);
    const [figureResult, commentResult] = await Promise.all([
      supabase.rpc("class_rating_figures", { from_at: fromAt, target_club: clubId, to_at: toAt }),
      supabase.rpc("class_rating_comments", { from_at: fromAt, max_rows: 10, target_club: clubId, to_at: toAt }),
    ]);
    for (const [scope, result] of [["reports.class_rating_figures", figureResult], ["reports.class_rating_comments", commentResult]] as const) {
      if (result.error && classifyDbError(result.error) !== "schema-outdated") logDbError(scope, result.error);
    }
    figures = (figureResult.data ?? []) as ClassRatingFigure[];
    comments = (commentResult.data ?? []) as ClassRatingComment[];
  }
  const { coaches, projects } = ratingTables(figures);

  return (
    <section aria-labelledby="report-ratings-title" className={`${card} mt-6`}>
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="report-ratings-title">
        <Star className="size-5 text-brand-600" aria-hidden="true" />
        คะแนนคาบเรียนจากผู้เรียน
      </h2>
      <p className="mt-1 text-sm text-ink-muted">ผู้เรียนให้ 1–5 ดาวได้ภายใน 7 วันหลังคาบที่มาเรียน ไม่แสดงชื่อผู้เรียน</p>
      {coaches.length ? (
        <>
          <RatingTable caption="คะแนนเฉลี่ยแยกตามผู้สอน" head="ผู้สอน" lines={coaches} />
          <RatingTable caption="คะแนนเฉลี่ยแยกตามโครงการ" head="โครงการ" lines={projects} />
          {comments.length ? (
            <div className="mt-4">
              <h3 className="text-base font-semibold text-ink">ความเห็นล่าสุด</h3>
              <ul className="mt-2 divide-y divide-line">
                {comments.map((item, index) => (
                  <li className="py-2.5 text-sm" key={`${item.class_day}-${index}`}>
                    <p className="flex flex-wrap items-center gap-x-2 text-ink-muted">
                      <span className="inline-flex items-center gap-1 font-semibold text-ink">
                        <Star aria-hidden="true" className="size-4 fill-current text-gold-500" />
                        {item.stars}
                      </span>
                      <span>{item.coach}</span>
                      <span>· {item.project}</span>
                      <span className="tabular-nums">· {formatThaiDateShort(item.class_day)}</span>
                    </p>
                    <p className="mt-0.5 whitespace-pre-line text-ink">{item.comment}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">ยังไม่มีคะแนนในช่วงนี้</p>
      )}
    </section>
  );
}
