import { ChevronDown, TrendingUp } from "lucide-react";

import { card } from "@/components/ui/styles";
import { bangkokDate } from "@/lib/lessons/booking";
import { revenueTicks } from "@/lib/reports/revenue";
import { type WeeklyFigure, type WeeklyPoint, formatWeeklyHours, sampleWeeklyFigures, weeklyTrend } from "@/lib/reports/weekly";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Series colour of all three charts: one measure each, so one hue (the first slot of the reports'
 * validated palette, as in the revenue chart). It is above 3:1 on white; text never uses it.
 */
const SERIES = "#2a78d6";

const PLOT_HEIGHT = 150;
const TOP = 24;
const BOTTOM = 28;
const LEFT = 34;
const RIGHT = 10;
const BAND = 19;
const BAR = 12;
const RADIUS = 4;

function roundedTopPath(x: number, y: number, width: number, height: number) {
  const r = Math.min(RADIUS, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

type ChartProps = {
  /** what one value means, for the readout and the table ("อัตรามาเรียน") */
  measure: string;
  formatAxis: (value: number) => string;
  formatValue: (value: number) => string;
  id: string;
  points: WeeklyPoint[];
  summary: string;
  ticks: number[];
  title: string;
};

/**
 * One measure over the weeks as columns. Server-rendered SVG; each column has a hover/focus readout,
 * the latest week with a value carries the one direct label, and the table view has every number.
 */
function WeeklyChart({ formatAxis, formatValue, id, measure, points, summary, ticks, title }: ChartProps) {
  // The y-axis labels sit in their own column outside the scroller, so they never scroll away.
  const width = points.length * BAND + RIGHT;
  const height = TOP + PLOT_HEIGHT + BOTTOM;
  const yMax = ticks[ticks.length - 1] || 1;
  const y = (value: number) => TOP + PLOT_HEIGHT - (Math.min(value, yMax) / yMax) * PLOT_HEIGHT;
  const latest = [...points].reverse().find((point) => point.value !== null && point.value > 0);

  return (
    <figure aria-labelledby={`${id}-title`} className="grid min-w-0 content-start gap-2 rounded-xl border border-line p-4" data-chart={id}>
      <figcaption>
        <span className="block text-sm font-semibold text-ink" id={`${id}-title`}>
          {title}
        </span>
        <span className="mt-0.5 block text-xs text-ink-muted">{summary}</span>
      </figcaption>
      <div className="flex">
        <svg aria-hidden="true" className="block shrink-0" height={height} width={LEFT}>
          {ticks.map((tick) => (
            <text dominantBaseline="middle" fill="#667085" fontSize={11} key={tick} style={{ fontVariantNumeric: "tabular-nums" }} textAnchor="end" x={LEFT - 5} y={y(tick)}>
              {formatAxis(tick)}
            </text>
          ))}
        </svg>
      {/* dir="rtl" on the scroller: when the box is narrower than the chart it opens at the newest weeks. */}
      <div className="min-w-0 flex-1 overflow-x-auto pb-1" dir="rtl">
        <div className="relative" dir="ltr" style={{ height, width }}>
          <svg aria-label={`${title}: ${summary} · ตัวเลขทุกสัปดาห์อยู่ในตารางใต้กราฟ`} className="block" height={height} role="img" width={width}>
            {ticks.map((tick) => (
              <line key={tick} stroke={tick === 0 ? "#c4cad4" : "#e2e8ef"} strokeWidth={1} x1={0} x2={width - RIGHT} y1={Math.round(y(tick)) + 0.5} y2={Math.round(y(tick)) + 0.5} />
            ))}
            {points.map((point, index) => {
              const x = index * BAND + (BAND - BAR) / 2;
              const top = point.value === null ? null : y(point.value);
              const barHeight = top === null ? 0 : TOP + PLOT_HEIGHT - top;
              return (
                <g key={point.week}>
                  {top !== null && barHeight >= 0.5 ? <path d={roundedTopPath(x, top, BAR, barHeight)} fill={SERIES} /> : null}
                  {(points.length - 1 - index) % 3 === 0 ? (
                    <text fill="#667085" fontSize={11} textAnchor="middle" x={index * BAND + BAND / 2} y={TOP + PLOT_HEIGHT + 18}>
                      {point.label}
                    </text>
                  ) : null}
                  {latest?.week === point.week && top !== null ? (
                    <text fill="#1f2937" fontSize={12} fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }} textAnchor="middle" x={index * BAND + BAND / 2} y={top - 6}>
                      {formatValue(point.value ?? 0)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
          {points.map((point, index) => (
            <div
              aria-label={`${point.longLabel}: ${measure} ${point.value === null ? "ไม่มีข้อมูล" : formatValue(point.value)} · ${point.detail}`}
              className="group absolute rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              key={point.week}
              role="img"
              style={{ height: TOP + PLOT_HEIGHT - 4, left: index * BAND, top: 4, width: BAND }}
              tabIndex={0}
            >
              <span aria-hidden="true" className="absolute inset-0 rounded-md bg-ink/5 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100" />
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0 z-10 hidden w-44 rounded-lg border border-line bg-white p-3 text-left shadow-card group-hover:block group-focus-visible:block ${index >= points.length / 2 ? "right-full mr-2" : "left-full ml-2"}`}
              >
                <span className="block text-xs text-ink-subtle">{point.longLabel}</span>
                <span className="mt-0.5 block text-h3 font-semibold tabular-nums text-ink">{point.value === null ? "—" : formatValue(point.value)}</span>
                <span className="mt-1 block text-sm text-ink-muted">{point.detail}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      </div>
      <details className="group rounded-lg border border-line">
        <summary className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-brand-600 hover:bg-brand-50">
          ดูเป็นตาราง
          <ChevronDown aria-hidden="true" className="size-4 text-ink-subtle transition group-open:rotate-180" />
        </summary>
        <div className="overflow-x-auto border-t border-line px-3 pb-2">
          <table className="w-full text-sm">
            <caption className="sr-only">{title} รายสัปดาห์</caption>
            <thead className="border-b border-line">
              <tr>
                <th className="whitespace-nowrap py-2 pr-3 text-left text-xs font-medium text-ink-muted" scope="col">
                  สัปดาห์
                </th>
                <th className="whitespace-nowrap py-2 text-right text-xs font-medium text-ink-muted" scope="col">
                  {measure}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {points.map((point) => (
                <tr key={point.week}>
                  <th className="py-1.5 pr-3 text-left font-normal text-ink" scope="row">
                    {point.longLabel}
                    <span className="block text-xs text-ink-muted">{point.detail}</span>
                  </th>
                  <td className="whitespace-nowrap py-1.5 text-right align-top font-semibold tabular-nums text-ink">{point.value === null ? "—" : formatValue(point.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const percent = (value: number) => `${value.toLocaleString("th-TH", { maximumFractionDigits: 1 })}%`;
const stars = (value: number) => value.toLocaleString("th-TH", { maximumFractionDigits: 2, minimumFractionDigits: value % 1 ? 1 : 0 });

/**
 * "แนวโน้ม 12 สัปดาห์" on the reports page: how many came to the classes, the learners' stars, and
 * the hours taught, week by week. Not tied to the period picker above: always the last 12 weeks.
 */
export async function ReportsWeeklyTrends({ bypass, clubId }: { bypass: boolean; clubId: string | null }) {
  let rows: WeeklyFigure[] = [];
  let failed = false;
  if (bypass) {
    const today = new Date(`${bangkokDate()}T00:00:00Z`);
    const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    rows = sampleWeeklyFigures(monday);
  } else if (clubId) {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("weekly_teaching_figures", { target_club: clubId, weeks: 12 });
    if (error && classifyDbError(error) !== "schema-outdated") logDbError("reports.weekly_teaching_figures", error);
    failed = Boolean(error);
    rows = (data ?? []) as WeeklyFigure[];
  }
  if (!rows.length && !failed) return null;
  const trend = weeklyTrend(rows);
  const { totals } = trend;
  const hourTicks = revenueTicks(Math.max(...trend.hours.map((point) => point.value ?? 0)), 3);

  return (
    <section aria-labelledby="report-trends-title" className={`${card} mt-6`} id="trends">
      <h2 className="flex items-center gap-2 text-h3 font-semibold text-ink" id="report-trends-title">
        <TrendingUp aria-hidden="true" className="size-5 text-brand-600" />
        แนวโน้ม 12 สัปดาห์
      </h2>
      <p className="mt-1 text-sm text-ink-muted">ไม่ขึ้นกับช่วงวันที่ด้านบน นับคาบที่เลิกสอนแล้ว ไม่นับโครงการทดสอบ ชี้หรือแตะแท่งเพื่อดูตัวเลข</p>
      {failed ? (
        <p className="mt-3 text-sm text-ink-muted">อ่านข้อมูลแนวโน้มไม่สำเร็จ ลองเปิดหน้าใหม่</p>
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <WeeklyChart
            formatAxis={(value) => `${value}%`}
            formatValue={percent}
            id="trend-attendance"
            measure="อัตรามาเรียน"
            points={trend.attendance}
            summary={totals.marked ? `รวม 12 สัปดาห์ มา ${totals.came.toLocaleString("th-TH")} จาก ${totals.marked.toLocaleString("th-TH")} ที่เช็กชื่อ` : "ยังไม่มีการเช็กชื่อ"}
            ticks={[0, 25, 50, 75, 100]}
            title="อัตรามาเรียน (คาบโครงการ)"
          />
          <WeeklyChart
            formatAxis={(value) => String(value)}
            formatValue={stars}
            id="trend-stars"
            measure="ดาวเฉลี่ย"
            points={trend.stars}
            summary={totals.stars === null ? "ยังไม่มีคะแนน" : `เฉลี่ย ${stars(totals.stars)} ดาว จาก ${totals.ratings.toLocaleString("th-TH")} คะแนน`}
            ticks={[0, 1, 2, 3, 4, 5]}
            title="ดาวเฉลี่ยจากผู้เรียน (เต็ม 5)"
          />
          <WeeklyChart
            formatAxis={(value) => formatWeeklyHours(value)}
            formatValue={(value) => `${formatWeeklyHours(value)} ชม.`}
            id="trend-hours"
            measure="ชั่วโมงสอน"
            points={trend.hours}
            summary={`รวม ${formatWeeklyHours(totals.hours)} ชม. ${totals.classes.toLocaleString("th-TH")} คาบและรอบ`}
            ticks={hourTicks.length > 1 ? hourTicks : [0, 1]}
            title="ชั่วโมงสอนรวมทุกผู้สอน"
          />
        </div>
      )}
    </section>
  );
}
