import type pg from "pg";

/** A competition set up the way staff would: course with two tees, event, groups, entries, members. */

/** Real 18 holes: par 72; stroke index as a course prints it. */
export const COURSE = {
  par: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5],
  strokeIndex: [7, 3, 17, 1, 11, 9, 15, 5, 13, 8, 18, 2, 12, 10, 4, 16, 6, 14],
};

export const today = "(now() at time zone 'Asia/Bangkok')::date";

export async function enableEventModules(db: pg.Client, clubId: string) {
  await db.query(
    "insert into public.club_modules (club_id, module_key, enabled) values ($1, 'events', true), ($1, 'scores', true) on conflict (club_id, module_key) do update set enabled = true",
    [clubId],
  );
}

export async function seedCourse(db: pg.Client, clubId: string) {
  const courseId = (await db.query<{ id: string }>("insert into public.golf_courses (club_id, name, province) values ($1, 'สนามทดสอบ E2E', 'ปทุมธานี') returning id", [clubId])).rows[0].id;
  const tee = async (name: string, rating: number, slope: number) =>
    (
      await db.query<{ id: string }>(
        "insert into public.golf_course_tees (club_id, course_id, name, course_rating, slope_rating, par, stroke_index) values ($1, $2, $3, $4, $5, $6, $7) returning id",
        [clubId, courseId, name, rating, slope, COURSE.par, COURSE.strokeIndex],
      )
    ).rows[0].id;
  return { courseId, red: await tee("ทีแดง", 69.8, 118), white: await tee("ทีขาว", 71.2, 125) };
}

export type EventSeed = {
  /** The announcement entrants acknowledge. */
  announcement?: string | null;
  capacity?: number | null;
  courseTeeId?: string | null;
  /** SQL date expression; default a week from now. */
  dateSql?: string;
  divisions?: string[];
  entryMode?: "member" | "form_members" | "form_public";
  fee?: number;
  name?: string;
  requireAssociation?: boolean;
  requireClubMember?: boolean;
  /** false = entrants pay after the check. */
  slipWithEntry?: boolean;
  slug?: string | null;
  status?: string;
};

export async function seedEvent(db: pg.Client, clubId: string, seed: EventSeed = {}) {
  return (
    await db.query<{ id: string }>(
      `insert into public.events (club_id, name, event_type, event_date, tee_off_time, status, member_price, capacity, course_tee_id,
         entry_mode, entry_slug, entry_divisions, require_association, require_club_member, entry_terms, slip_with_entry)
       values ($1, $2, 'tournament', ${seed.dateSql ?? `${today} + 7`}, '07:00', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
      [
        clubId,
        seed.name ?? "คัดตัวนักกีฬา E2E",
        seed.status ?? "open",
        seed.fee ?? 0,
        seed.capacity ?? null,
        seed.courseTeeId ?? null,
        seed.entryMode ?? "form_public",
        seed.slug === undefined ? "e2e-selection" : seed.slug,
        seed.divisions ?? ["ชาย", "หญิง"],
        seed.requireAssociation ?? false,
        seed.requireClubMember ?? false,
        seed.announcement ?? null,
        seed.slipWithEntry ?? true,
      ],
    )
  ).rows[0].id;
}

export type EntrySeed = {
  associationCode?: string;
  code: string;
  division?: string;
  first: string;
  handicap?: string;
  last: string;
  phone?: string;
  prefix?: string;
};

/** Enters somebody through the same database function the form uses (no slip: add a payment with seedPayment). */
export async function seedEntry(db: pg.Client, eventId: string, entry: EntrySeed) {
  const version = (await db.query<{ entry_terms_version: number }>("select entry_terms_version from public.events where id = $1", [eventId])).rows[0].entry_terms_version;
  const row = (
    await db.query<{ entry: { ref: string; registration_id: string; status: string; token: string } }>("select public.submit_event_entry($1, $2::jsonb) as entry", [
      eventId,
      JSON.stringify({
        association_code: entry.associationCode ?? "",
        division: entry.division ?? "ชาย",
        employee_code: entry.code,
        first_name: entry.first,
        handicap: entry.handicap ?? "",
        last_name: entry.last,
        phone: entry.phone ?? "0812345678",
        terms_version: String(version),
        title_prefix: entry.prefix ?? "",
      }),
    ])
  ).rows[0].entry;
  return { ref: row.ref, registrationId: row.registration_id, status: row.status, token: row.token };
}

/** The payment that came with an entry's slip. `slip`: with a file on record (no picture behind it), so staff can accept it without writing why. */
export async function seedPayment(
  db: pg.Client,
  clubId: string,
  registrationId: string,
  payment: { amount: number; payer?: string; slip?: boolean; status?: "review" | "approved" | "rejected" | "refunded" },
) {
  const id = (
    await db.query<{ id: string }>(
      `insert into public.payment_records (club_id, event_registration_id, member_id, purpose, amount, status, transferred_at, payer_name)
       select $1, r.id, r.member_id, 'event', $3, $4, now(), $5 from public.event_registrations r where r.id = $2 returning id`,
      [clubId, registrationId, payment.amount, payment.status ?? "review", payment.payer ?? "ผู้โอน ทดสอบ"],
    )
  ).rows[0].id;
  if (payment.slip) {
    await db.query(
      `with slip as (
         insert into public.files (club_id, bucket, object_path, category, mime_type) values ($1, 'payment-proofs', $2, 'event_payment_proof', 'image/png') returning id
       )
       update public.payment_records set slip_file_id = (select id from slip) where id = $3`,
      [clubId, `event/e2e/${id}.png`, id],
    );
  }
  if ((payment.status ?? "review") === "review") {
    await db.query("update public.event_registrations set status = 'payment_review' where id = $1 and status = 'pending_payment'", [registrationId]);
  }
  return id;
}

export async function seedGroup(db: pg.Client, clubId: string, eventId: string, group: { capacity?: number; no: number; registrations?: string[]; startHole?: number; teeTime?: string }) {
  const id = (
    await db.query<{ id: string }>(
      "insert into public.event_pairing_groups (club_id, event_id, group_no, start_hole, tee_time, capacity) values ($1, $2, $3, $4, $5, $6) returning id",
      [clubId, eventId, group.no, group.startHole ?? 1, group.teeTime ?? "07:00", group.capacity ?? 4],
    )
  ).rows[0].id;
  if (group.registrations?.length) {
    await db.query("update public.event_registrations set pairing_group_id = $1 where id = any($2::uuid[])", [id, group.registrations]);
  }
  return id;
}

/** Gross stroke play ranked by division, players keep their own score. */
export async function seedCompetition(db: pg.Client, clubId: string, eventId: string, rules: Record<string, unknown> = {}, status = "scoring") {
  return (
    await db.query<{ id: string }>(
      "insert into public.competitions (club_id, event_id, name, rules, status, player_scoring) values ($1, $2, 'คัดตัวนักกีฬา E2E', $3::jsonb, $4, true) returning id",
      [clubId, eventId, JSON.stringify({ divisions: ["ชาย", "หญิง"], flightBy: "division", format: "stroke_gross", handicapSource: "none", pars: COURSE.par, strokeIndex: COURSE.strokeIndex, ...rules }), status],
    )
  ).rows[0].id;
}

/** An active member with a login (created by createLogin) or without one (login = null). */
export async function seedMember(
  db: pg.Client,
  clubId: string,
  member: { code: string; email?: string; first: string; last: string; phone?: string; status?: string; userId?: string | null },
) {
  if (member.userId) {
    await db.query("insert into public.profiles (id, display_name, phone) values ($1, $2, $3) on conflict (id) do nothing", [
      member.userId,
      `${member.first} ${member.last}`,
      member.phone ?? "0812345678",
    ]);
  }
  return (
    await db.query<{ id: string }>(
      `insert into public.members (club_id, user_id, first_name, last_name, full_name, email, phone, employee_code, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [clubId, member.userId ?? null, member.first, member.last, `${member.first} ${member.last}`, member.email ?? null, member.phone ?? "0812345678", member.code, member.status ?? "active"],
    )
  ).rows[0].id;
}
