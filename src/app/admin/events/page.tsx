import { ChevronRight, MapPin } from "lucide-react";
import Link from "next/link";

import { EventsCopyLinkButton } from "@/components/events-copy-link-button";
import { EventsEntrySetup } from "@/components/events-entry-setup";
import { LoadErrorBanner, StatusBanner, toneForStatus } from "@/components/status-banner";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { buttonClass, fieldInput, fieldLabel } from "@/components/ui/styles";
import { resolveAccess } from "@/lib/auth/access";
import { getSessionRoleKeys, requireAdminArea } from "@/lib/auth/admin-area";
import { formatFee, formatThaiDateShort, formatThaiTime } from "@/lib/display";
import { type EntryMode, entryModeLabels, usesEntryForm } from "@/lib/entries/labels";
import { bangkokDate } from "@/lib/entries/state";
import { eventAdminRoles } from "@/lib/events/workflow-setup";
import { pickFilter } from "@/lib/filters";
import { appIcons } from "@/lib/icons";
import { eventStatusLabels, eventStatusOptions, eventTypeLabels } from "@/lib/labels";
import { sanitizeForFilter } from "@/lib/search/rank";
import { collectLoadErrors, dbFailureMessages } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

type AdminEventsPageProps = {
  searchParams: Promise<{ bypass?: string; edit?: string; event?: string; filter?: string; q?: string; status?: string }>;
};

type Count = { count: number }[];

type EventRow = {
  archived_at: string | null;
  capacity: number | null;
  entry_mode: EntryMode;
  entry_slug: string | null;
  event_date: string;
  event_type: string;
  guest_price: number;
  id: string;
  member_price: number;
  name: string;
  queue: Count;
  seats: Count;
  status: string;
  tee_off_time: string | null;
  venue: string | null;
  /** Entries staff still have to check. Rows, because counting needs a right to every column, the entrant's key too. */
  waiting: unknown[];
};

const LIMIT = 80;

const sampleEvents: EventRow[] = [
  {
    archived_at: null,
    capacity: 72,
    entry_mode: "member",
    entry_slug: null,
    event_date: "2099-08-15",
    event_type: "golf_round",
    guest_price: 2800,
    id: "sample-event-1",
    member_price: 2200,
    name: "ออกรอบประจำเดือน PEAGC",
    queue: [{ count: 0 }],
    seats: [{ count: 58 }],
    status: "open",
    tee_off_time: "11:30",
    venue: "สนามกอล์ฟรอยัล",
    waiting: [],
  },
  {
    archived_at: null,
    capacity: 48,
    entry_mode: "form_public",
    entry_slug: "selection-sep-2099",
    event_date: "2099-09-05",
    event_type: "tournament",
    guest_price: 0,
    id: "sample-event-2",
    member_price: 1500,
    name: "คัดตัวนักกีฬา",
    queue: [{ count: 2 }],
    seats: [{ count: 48 }],
    status: "open",
    tee_off_time: "07:00",
    venue: "สนามกอล์ฟกรุงเทพ",
    waiting: Array(6).fill(null),
  },
];

const statusMessages: Record<string, string> = {
  ...dbFailureMessages,
  "event-archived": "เก็บถาวรแล้ว ซ่อนจากรายการนี้และหน้าสมาชิก ดูหรือนำกลับได้ที่สถานะ “เก็บถาวร”",
  "missing-event": "ไม่พบกิจกรรมนี้ในชมรมของคุณ",
  "missing-required": "ข้อมูลไม่ครบ ลองอีกครั้ง",
  "update-not-found": "ไม่พบกิจกรรมนี้ หรือบัญชีนี้ไม่มีสิทธิ์แก้ไข",
};

async function loadEvents(clubId: string, filter: string, q: string) {
  const supabase = await createClient();
  const archived = filter === "archived";
  const term = sanitizeForFilter(q);
  let query = supabase
    .from("events")
    .select(
      "id, name, event_type, venue, event_date, tee_off_time, capacity, member_price, guest_price, status, archived_at, entry_mode, entry_slug, seats:event_registrations(count), queue:event_registrations(count), waiting:event_entries(registration_id, event_registrations!inner())",
    )
    .eq("club_id", clubId)
    .not("seats.status", "in", "(cancelled,no_show,waitlist,draft)")
    .eq("queue.status", "waitlist")
    .eq("waiting.review_status", "waiting")
    .in("waiting.event_registrations.status", ["pending_review", "waitlist"]);
  // An archived event is listed there only, whatever its last status was.
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (!archived && filter !== "all") query = query.eq("status", filter);
  if (term) query = query.or(`name.ilike.*${term}*,venue.ilike.*${term}*`);
  return query.order("event_date", { ascending: false }).order("id").limit(LIMIT);
}

function EventItem({ event, highlighted }: { event: EventRow; highlighted: boolean }) {
  const status = event.archived_at ? "archived" : event.status;
  const [seats, queue] = [event.seats, event.queue].map((count) => count[0]?.count ?? 0);
  const waiting = event.waiting.length;
  const form = usesEntryForm(event.entry_mode);
  const over = ["archived", "cancelled", "completed"].includes(status);
  return (
    <li
      className={`relative grid scroll-mt-24 gap-3 px-4 py-4 transition sm:px-5 lg:grid-cols-[minmax(0,1.5fr)_9rem_minmax(0,1fr)_12.5rem_1.25rem] lg:items-center lg:gap-4 ${highlighted ? "bg-brand-50" : "hover:bg-canvas"}`}
      id={`event-${event.id}`}
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* The whole row opens the event. */}
          <Link className="font-semibold text-ink after:absolute after:inset-0" href={`/admin/events/${event.id}`}>
            {event.name}
          </Link>
          <StatusBadge kind="event" status={status}>{eventStatusLabels[status] ?? status}</StatusBadge>
        </p>
        <p className="mt-1 text-sm text-ink-muted">
          {eventTypeLabels[event.event_type] ?? event.event_type} · {event.venue?.trim() || "รอแจ้งสนาม"} · {entryModeLabels[event.entry_mode]}
        </p>
      </div>
      <p className="text-sm">
        <span className="font-medium text-ink lg:block">{formatThaiDateShort(event.event_date)}</span>{" "}
        <span className="text-ink-muted">
          ออกรอบ <span className="tabular-nums">{formatThaiTime(event.tee_off_time)}</span>
        </span>
      </p>
      <div className="text-sm">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink">
          <span>
            สมัครแล้ว{" "}
            <span className="font-semibold tabular-nums">
              {seats}
              {event.capacity ? `/${event.capacity}` : ""}
            </span>{" "}
            คน
          </span>
          {queue ? <span className="text-ink-muted">คิวสำรอง <span className="tabular-nums">{queue}</span></span> : null}
          {waiting ? (
            <Link className="relative inline-flex min-h-11 items-center font-semibold text-warning underline underline-offset-4 sm:min-h-0" href={`/admin/events/${event.id}/entries`}>
              รอตรวจ <span className="ml-1 tabular-nums">{waiting}</span>&nbsp;ใบ
            </Link>
          ) : null}
        </p>
        <p className="mt-0.5 text-ink-muted tabular-nums">
          {form ? `ค่าสมัคร ${formatFee(event.member_price)}` : `สมาชิก ${formatFee(event.member_price)} · แขก ${formatFee(event.guest_price)}`}
        </p>
      </div>
      <div className="relative w-fit max-lg:empty:hidden lg:justify-self-end">
        {form && event.entry_slug && !over ? <EventsCopyLinkButton label="คัดลอกลิงก์รับสมัคร" path={`/apply/${event.entry_slug}`} size="sm" title={event.name} /> : null}
      </div>
      <ChevronRight aria-hidden="true" className="hidden size-5 text-ink-subtle lg:block" />
    </li>
  );
}

function EventGroup({ events, highlight, title }: { events: EventRow[]; highlight?: string; title: string }) {
  if (!events.length) return null;
  return (
    <section className="mt-6">
      <h2 className="text-h3 font-semibold text-ink">{title}</h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-white shadow-card">
        {events.map((event) => <EventItem event={event} highlighted={event.id === highlight} key={event.id} />)}
      </ul>
    </section>
  );
}

export default async function AdminEventsPage({ searchParams }: AdminEventsPageProps) {
  const params = await searchParams;
  const edit = params.edit?.trim();
  const access = await resolveAccess({
    allowBypassRole: "admin",
    nextPath: edit ? `/admin/events?edit=${encodeURIComponent(edit)}` : "/admin/events",
    requiredRole: "admin",
    searchParams: params,
  });
  await requireAdminArea("events", access);
  if (edit) return <EventsEntrySetup clubId={access.clubId} eventId={edit === "new" ? null : edit} />;

  const q = params.q?.trim() ?? "";
  // `status` carries the result of an action; older links also put the filter there.
  const filter = pickFilter(params.filter ?? params.status, eventStatusOptions);
  const bypass = access.isBypass ? "bypass=admin" : "";
  const path = (href: string) => (bypass ? `${href}${href.includes("?") ? "&" : "?"}${bypass}` : href);

  const { data, error } = access.clubId ? await loadEvents(access.clubId, filter, q) : { data: sampleEvents, error: null };
  const events = (data ?? []) as unknown as EventRow[];
  const canCreate = access.isBypass || (await getSessionRoleKeys(access.clubId)).some((role) => eventAdminRoles.includes(role));
  const today = bangkokDate(new Date());
  const statusMessage = params.status ? statusMessages[params.status] : null;
  const filtered = Boolean(q) || filter !== "all";
  const AddIcon = appIcons.add;
  const SearchIcon = appIcons.search;

  return (
    <main className="min-h-screen px-4 py-6 text-ink sm:px-6">
      <div className="mx-auto w-full max-w-7xl">
        <PageHeader
          actions={
            <>
              <Link className={buttonClass("secondary", "md")} href={path("/admin/events/handicap")}>แต้มต่อชมรม</Link>
              <Link className={buttonClass("secondary", "md")} href={path("/admin/events/merit")}>อันดับสะสม</Link>
              <Link className={buttonClass("secondary", "md")} href={path("/admin/events/courses")}>
                <MapPin aria-hidden="true" className="size-4" />
                สนามและที
              </Link>
              {canCreate ? (
                <Link className={buttonClass("primary", "md")} href={path("/admin/events?edit=new")}>
                  <AddIcon aria-hidden="true" className="size-4" />
                  สร้างกิจกรรม
                </Link>
              ) : null}
            </>
          }
          title="กิจกรรมออกรอบ"
        />

        {statusMessage ? <StatusBanner className="mt-5" floating tone={toneForStatus(params.status)}>{statusMessage}</StatusBanner> : null}
        <LoadErrorBanner error={collectLoadErrors("admin.events", [{ error, label: "รายการกิจกรรม" }])} />
        {access.isBypass ? <StatusBanner className="mt-5" tone="warning">โหมดทดลอง: แสดงข้อมูลตัวอย่างและบันทึกไม่ได้ ต้องปิดโหมดนี้ก่อนเปิดใช้งานจริง</StatusBanner> : null}

        <form className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
          {access.isBypass ? <input name="bypass" type="hidden" value="admin" /> : null}
          <label className="block">
            <span className={fieldLabel}>ค้นหา</span>
            <input className={fieldInput} defaultValue={q} name="q" placeholder="ชื่อกิจกรรมหรือสนาม" type="search" />
          </label>
          <label className="block">
            <span className={fieldLabel}>สถานะ</span>
            <select className={fieldInput} defaultValue={filter} name="filter">
              <option value="all">ทุกสถานะ</option>
              {eventStatusOptions.map((value) => <option key={value} value={value}>{eventStatusLabels[value]}</option>)}
            </select>
          </label>
          <button className={buttonClass("secondary", "md")} type="submit">
            <SearchIcon aria-hidden="true" className="size-4" />
            ค้นหา
          </button>
        </form>

        {/* The list is newest first; what comes next is read from today on. */}
        <EventGroup events={events.filter((event) => event.event_date >= today).reverse()} highlight={params.event} title="กำลังจะมาถึง" />
        <EventGroup events={events.filter((event) => event.event_date < today)} highlight={params.event} title="ผ่านไปแล้ว" />
        {events.length === LIMIT ? <p className="mt-3 text-sm text-ink-subtle">แสดง {LIMIT} งานล่าสุด ค้นหาด้วยชื่อหรือสนามเพื่อดูงานที่เก่ากว่า</p> : null}

        {events.length || error ? null : (
          <div className="mt-6 flex flex-col items-center gap-3 rounded-xl border border-line bg-white px-5 py-10 text-center shadow-card">
            <p className="text-sm text-ink-muted">{filtered ? "ไม่พบกิจกรรมที่ตรงกับคำค้นหรือสถานะที่เลือก" : "ยังไม่มีกิจกรรม เริ่มจากปุ่ม “สร้างกิจกรรม”"}</p>
            {filtered ? <Link className={buttonClass("secondary", "sm")} href={path("/admin/events")}>ล้างตัวกรอง</Link> : null}
          </div>
        )}
      </div>
    </main>
  );
}
