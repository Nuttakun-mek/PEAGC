import { formatThaiDateShort } from "@/lib/display";
import { type EntitlementEvent, entitlementEventLabels } from "@/lib/lessons/applicant-links";

/**
 * Append-only history of a person's lesson entitlement (lesson_entitlement_events), oldest first:
 * rights granted, bookings, credits returned, attendance, staff adjustments and member-number links.
 */
export function LessonEntitlementHistory({ events, emptyText = "ยังไม่มีประวัติสิทธิ์การเรียน" }: { emptyText?: string; events: EntitlementEvent[] }) {
  if (!events.length) {
    return <p className="text-sm text-ink-muted">{emptyText}</p>;
  }
  return (
    <ol className="divide-y divide-line rounded-lg border border-line">
      {events.map((event) => (
        <li className="grid gap-1 px-4 py-2.5 text-sm sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-3" key={event.id}>
          <span className="tabular-nums text-ink-subtle">{formatThaiDateShort(event.occurred_at)}</span>
          <span className="min-w-0">
            <span className="font-semibold text-ink">{entitlementEventLabels[event.event_type] ?? event.event_type}</span>
            {event.source_ref ? <span className="text-ink-muted"> · {event.source_ref}</span> : null}
            {event.reason ? <span className="block text-ink-muted">{event.reason}</span> : null}
          </span>
          <span
            className={`tabular-nums font-semibold sm:text-right ${event.delta_sessions > 0 ? "text-success" : event.delta_sessions < 0 ? "text-danger" : "text-ink-subtle"}`}
          >
            {event.delta_sessions > 0 ? `ได้ ${event.delta_sessions} คาบ` : event.delta_sessions < 0 ? `ใช้ ${-event.delta_sessions} คาบ` : "–"}
          </span>
        </li>
      ))}
    </ol>
  );
}
