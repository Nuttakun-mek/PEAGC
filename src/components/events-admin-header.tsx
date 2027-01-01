import Link from "next/link";
import { ArrowLeft, CalendarDays, Clock, MapPin, Pencil } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { usesEntryForm } from "@/lib/entries/labels";
import type { AdminEvent } from "@/lib/events/admin-event";
import type { EventAdminTab } from "@/lib/events/staff";
import { eventStatusLabels } from "@/lib/labels";

/** `rest` is left out on phones (still read out), so all the tabs fit without scrolling sideways. */
const tabs: { key: EventAdminTab; label: string; path: string; rest?: string }[] = [
  { key: "overview", label: "ภาพรวม", path: "", rest: "และเช็กอิน" },
  { key: "entries", label: "ใบสมัคร", path: "/entries" },
  { key: "pairing", label: "จัดก๊วน", path: "/pairing" },
  { key: "scoring", label: "สกอร์", path: "/scoring" },
  { key: "results", label: "ผล", path: "/results", rest: "และรางวัล" },
  { key: "analysis", label: "วิเคราะห์", path: "/analysis" },
];

/**
 * Top of every staff page of one event: the event's name, day and status, then its pages in the
 * order the work is done. The same row on each page, so staff never go back to the list to move on.
 * Reading it needs loadAdminEvent(); put page buttons (at most two) in `actions`.
 */
export function EventsAdminHeader({ actions, active, event }: { actions?: React.ReactNode; active: EventAdminTab | "settings"; event: AdminEvent }) {
  const status = event.archivedAt ? "archived" : event.status;
  // Entries that came in before the event went back to one-press sign-up still have to be decided.
  const shown = tabs.filter((tab) => tab.key !== "entries" || usesEntryForm(event.entryMode) || event.waitingReview > 0);
  return (
    <>
      <Link
        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-muted hover:text-brand-600 sm:min-h-0"
        href={`/admin/events?event=${event.id}#event-${event.id}`}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        กิจกรรมออกรอบ
      </Link>
      <div className="mt-2">
        <PageHeader
          actions={actions}
          description={
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-muted">
              <StatusBadge kind="event" status={status}>{eventStatusLabels[status] ?? status}</StatusBadge>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4 text-ink-subtle" aria-hidden="true" />
                {formatThaiDateLong(event.eventDate)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-4 text-ink-subtle" aria-hidden="true" />
                ออกรอบ <span className="tabular-nums">{formatThaiTime(event.teeOffTime)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 text-ink-subtle" aria-hidden="true" />
                {event.venue?.trim() || "รอแจ้งสนาม"}
              </span>
              {active === "settings" ? null : (
                <Link className="-my-3 inline-flex min-h-11 items-center gap-1.5 font-semibold text-brand-600 hover:underline sm:my-0 sm:min-h-0" href={`/admin/events?edit=${event.id}`}>
                  <Pencil className="size-4" aria-hidden="true" />
                  แก้ไขกิจกรรม
                </Link>
              )}
            </span>
          }
          title={event.name}
        />
      </div>
      <nav aria-label="หน้าของกิจกรรมนี้" className="mt-5">
        <ul className="flex flex-wrap border-b border-line sm:gap-1">
          {shown.map((tab) => {
            const current = tab.key === active;
            const waiting = tab.key === "entries" ? event.waitingReview : 0;
            return (
              <li key={tab.key}>
                <Link
                  aria-current={current ? "page" : undefined}
                  className={`-mb-px inline-flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-2 text-sm font-semibold transition sm:px-3 ${current ? "border-brand-600 text-brand-600" : "border-transparent text-ink-muted hover:border-line hover:text-brand-600"}`}
                  href={`/admin/events/${event.id}${tab.path}`}
                >
                  <span>
                    {tab.label}
                    {tab.rest ? <span className="max-sm:sr-only">{tab.rest}</span> : null}
                  </span>
                  {waiting ? (
                    <span className="rounded-full bg-warning-bg px-2 text-xs font-medium tabular-nums text-warning">
                      <span className="max-sm:sr-only">รอตรวจ </span>
                      {waiting}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
