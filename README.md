# PEAGC

PEA Golf Club (PEAGC) is a Thai-first responsive web application for golf club operations: members, events, registration, payment review, pairing, competition scoring, and future academy workflows.

## Current Scope

This repository is starting with Foundation + MVP 1.

- Foundation: Next.js App Router, TypeScript, Tailwind CSS, responsive admin shell
- Auth: Supabase SSR clients, Google/magic-link login, temporary bypass, protected setup bootstrap
- MVP 1: Login/member onboarding, profile with avatar upload, employee verification with employee database import, targeted Event/Lesson publishing by unit, atomic self-registration with automatic waitlist and auto-promotion, lesson slot booking/reschedule, Payment Review, participant/unpaid/pairing CSV exports, Pairing / Tee Time (tee-time or shotgun, split tee, auto-assign by registration/handicap/balanced), Check-in and no-show, score history, approval notification queue, Basic Competition (MVP 2: Stroke Gross/Net, Stableford, System 36, flights, countback, verify → publish, prizes), Smart Score OCR (Claude vision, human review board, photo history), finance & usage reports, per-module on/off switches
- Later: Basic Competition, Rule Builder, Smart Score OCR, Academy, Finance, Sponsor, Analytics

## Launch Plan: modules open one at a time

The club launches with **golf course booking only**; other member-facing parts are opened by an admin when ready, from **`/admin/settings` (เปิด/ปิดระบบ)**.

| Module key | What members get | Launch default |
| --- | --- | --- |
| `lessons` | course catalog, slot booking, waitlist, reschedule, cancel, calendar link | **on** |
| `events` | event sign-up (with waitlist), payment proof upload, tee time / group | off |
| `scores` | score history, hole-by-hole scores, awards | off |
| `news` | club news on the member page | off |

Member accounts, association-directory verification, and profiles are always on. A closed module is hidden from members, its member server actions refuse, and a DB trigger (`enforce_club_module`) blocks new bookings/registrations even through direct API calls. Club staff are exempt so they can prepare courses, slots and events before opening. Only `platform_owner` / `club_admin` can flip a switch; every change is audit logged.

## Scoring and Smart Score OCR

Scores are never overwritten. Every card typed or scanned becomes a new row in `score_entries` (insert-only for app users); a scorer then marks one entry per player as verified (`verified_scores`). Only verified cards reach the leaderboard, and each publication is frozen in `leaderboard_snapshots` together with the rule version it used. Rule changes are kept in `competition_rule_versions`.

OCR flow: officer photographs a card → the photo is stored first (private `scorecards` bucket, linked from `files`) → Claude transcribes each cell *as written* plus notation and confidence → `src/lib/ocr/notation.ts` converts marks to strokes against the competition pars and flags anything uncertain → the review board shows photo and grid side by side for correction and player matching → confirm creates `score_entries` with `source = 'ocr'` (the audit log records how many cells the reviewer corrected). Set `ANTHROPIC_API_KEY` in Vercel to enable reading (model `claude-opus-5-5`, server-side refusal fallback on); without it, photos are still stored and the board opens for manual entry beside the photo.

## Tech Stack

- Next.js 16 App Router
- React 19
- TypeScript
- Tailwind CSS 4
- Supabase PostgreSQL/Auth/Storage planned
- Deployed on Vercel (team PEA Golf Club, project `peagc`): https://peagc.vercel.app — env vars are set in the Vercel project; deploy with `vercel deploy --prod --scope pea-gc` or connect the GitHub repo for automatic deploys
- Regions: the Supabase project runs in AWS `ap-northeast-1` (Tokyo), so `vercel.json` pins Vercel Functions to `hnd1` (Tokyo). Every page makes several sequential Supabase calls; with functions in the default `iad1` (US East) each call crossed the Pacific (~150 ms). Check the live region with `curl -sI https://peagc.vercel.app/login | grep x-vercel-id` (`sin1::hnd1::…` = edge Singapore, function Tokyo)

## Getting Started

### One dev environment

Work in **one clone inside WSL (Ubuntu)**, for example `~/code/PEAGC`, opened with VS Code's WSL
extension. There is no dev container: it could not run the local Supabase stack, and it added a
second set of packages.

| Task | Needs |
|---|---|
| Edit and run the site (`npm run dev`) against the hosted Supabase | WSL + Node 22 |
| Unit tests, type check, lint, build | WSL + Node 22 |
| Local database (`npm run db:start`), `npm run test:e2e` | the above + Docker Desktop (WSL integration on) |
| Deploy | a push to `main`; nothing on this machine |

- Do not run the project from `C:` or `D:` (`/mnt/c`, `/mnt/d`): file access is slow, and installing
  from both Windows and Linux mixes native packages.
- WSL and Docker share one memory limit (WSL Settings → Memory and processor). Run one project's
  Supabase at a time and stop it when done: `npm run db:stop` keeps the data.
- If something hangs, run `npm run doctor`.

Install dependencies:

```bash
npm ci
```

Create a local environment file:

```bash
cp .env.example .env.local
```

Run the development server:

```bash
npm run dev
```

Open [http://127.0.0.1:3555](http://127.0.0.1:3555).

## Tests

| Command | What it checks | Where it runs | Writes data? |
|---|---|---|---|
| `npm test` | Unit tests (Vitest, `src/**/*.test.ts`) | Local | No |
| `npm run test:smoke` | Live site: public pages, login redirects, the deployed commit, security headers, admin pages behind login, and a speed budget per page (logged on every run) | Production (`SMOKE_BASE_URL`, default `https://peagc.vercel.app`) | No (signs in and opens pages only) |
| `npm run test:e2e` | Sign-up → staff approval → member number PEAGC-0100 → link to the earlier hh69 lesson application → entitlement history; review card (same person ticked and linked, someone else's data not, bulk approval of matching rows only); staff password reset; pair lessons (schedule, coach check-in, cancel/refill, make-up, instructor role); access control (members and visitors refused by staff pages and staff-only database functions); project data flow (application → member by employee code → classes → the member's page, swap/move, changed group or course length, next year's copy); classes outside the schedule (extra class for a whole group, make-up for an absence used once, all learners or none) the day board by role (a learner's page and data hold no other names) and the staff's look-only view of a member's page; learners looking after their own classes (rules set by staff, queue, automatic seat, group move, late cancellation, staff hand-out) and instructor codes; concurrency (two staff booking, cancelling or checking in at the same moment: no double seat, no credit spent twice); lesson admin layout (each tab's own add button, add form in a side panel that stays open on an error and closes on save) | Local Supabase only | Yes, local only |

**Smoke test after each deploy.** `.github/workflows/smoke.yml` runs on every push to `main`. It
waits until `/api/version` on production reports that commit (a branch push creates a separate
preview deployment, so the Vercel commit status alone is not enough), then runs the smoke test.
Admin pages need these repository secrets (GitHub → Settings → Secrets and variables → Actions):

- `SMOKE_ADMIN_EMAIL`, `SMOKE_ADMIN_PASSWORD`: a dedicated test admin, used for nothing else.
  Without them only the public checks run.
- Optional repository variable `SMOKE_ENROLL_SLUG`: a published hh69 project, to check its sign-up page.
- Speed budget: each page's HTML must arrive within 3 s and the page must finish loading within 6 s
  (measured from the GitHub runner in the US; the site runs in Tokyo). Every run prints a
  `[timing]` line per page. Override with `SMOKE_BUDGET_SERVER_MS` / `SMOKE_BUDGET_LOAD_MS`.

**E2E flow (local only).** It refuses to run unless the Supabase API and the database are on
this machine (`e2e/support/local-env.ts`), so it can never touch UAT or production.

```bash
npm run db:start                   # local stack (Docker)
npx supabase migration up --local  # bring the local schema up to date
npm run test:e2e                   # builds into .next-e2e with local keys, then runs the flow
```

On GitHub, `.github/workflows/e2e.yml` runs the same flow nightly (02:00 Bangkok) and on demand
(Actions → E2E → Run workflow) against a Supabase started inside the job. It does not run on
pushes, so deploys stay fast.

The flow creates its own club ("E2E"), an admin, and an hh69 application, and removes them at the
start of the next run. It needs a local database with no other active club. If Playwright's own
Chromium cannot start on your machine, point `PW_CHROMIUM_EXECUTABLE` at a Chromium or headless
shell binary.

## Security

- **Headers** (`next.config.ts`): HSTS, `nosniff`, framing limited to this site (`X-Frame-Options`
  and CSP `frame-ancestors`), `Referrer-Policy`, and a `Permissions-Policy` that allows only the
  camera (slip and scorecard photos). The smoke test checks them on production.
- **Database**: every table uses RLS; writes that need rules go through SQL functions that check
  the caller's role. Trigger functions are not callable through the API, and functions have a
  fixed `search_path` (migration `20261219130000_security_hardening.sql`).
- **Forgotten passwords**: a club manager sets a temporary password (shown once, never logged,
  at most 10 per manager per hour); the member must choose a new one at the next sign-in.
- **Dependencies**: `.github/workflows/security.yml` fails on a critical npm advisory (pull
  requests, pushes to `main`, weekly). Dependabot (`.github/dependabot.yml`) opens weekly update
  pull requests. Known open item: `xlsx` (admin spreadsheet import only) has advisories with no
  fixed release on npm.

## Project Files

- `src/app/page.tsx` - PEAGC dashboard shell
- `src/app/login` - Supabase magic-link login
- `src/app/member` - member portal preview
- `src/app/admin` - admin portal preview
- `src/app/admin/employees` - association member directory: monthly Excel (.xlsx) or CSV upload with replace mode, import history, stale-data warning, and the verification source for sign-ups
- `src/app/api/directory/check` - live employee-code lookup used by the sign-up form (masked result, signed-in users only)
- `src/lib/directory/import.ts` - header mapping, status normalisation, and row parsing for the directory upload (Vitest tests)
- `src/components/member-card.tsx`, `status-banner.tsx`, `employee-code-checker.tsx` - member UX building blocks (digital member card, toned feedback banners, live code check)
- `src/app/admin/events` - admin event list, search, create, and edit workflow
- `src/app/admin/events/[eventId]` - event day operations: participant list with check-in / no-show / cancel, pairing board (generate groups, auto-assign, move players, edit tee time / start hole), waitlist view
- `src/app/admin/events/[eventId]/export` - CSV exports: `?type=participants` (everyone + payment state), `?type=unpaid` (follow-up list), `?type=pairing` (tee sheet for the starter)
- `src/lib/events/pairing.ts` - pure helpers for seat accounting, tee sheet planning, auto-assignment strategies (Vitest tests)
- `src/lib/auth/staff.ts` - shared staff-role guard for server actions and route handlers
- `src/lib/csv.ts` - Excel-friendly CSV (BOM, CRLF, formula-injection guard) shared by all exports
- `src/app/admin/events/[eventId]/scoring` - competition rules (versioned), hole-by-hole entry, verify, OCR upload, live leaderboard, publish snapshot, award prizes
- `src/app/admin/events/[eventId]/scoring/ocr/[jobId]` - OCR review board: scorecard photo beside an editable grid; flagged cells highlighted, raw marks shown, name→player matching
- `src/lib/scoring/engine.ts` - pure scoring engine (formats, playing handicap, stroke allocation, stableford, System 36, flights, countback, pickups) with Vitest tests
- `src/lib/ocr/notation.ts` - deterministic golf notation interpreter (digits incl. Thai, +1/-1/E/0 relative cards, `/` ✓ par, B/Bo/DB/Eagle, X/NR/PU pickups, circle/square cross-check) and Thai/Latin name matching, with tests; `src/lib/ocr/claude.ts` - Claude vision transcription (structured output, refusal fallback)
- `src/app/admin/reports` - finance by event (approved/pending/refunded, CSV for accounting), lesson seat utilization per course, event fill/check-in/no-show, member counts (`src/lib/reports`)
- `src/app/admin/settings` - per-module on/off switches for the member portal (`src/lib/modules.ts` catalog + defaults, `src/lib/modules-server.ts` loader/guard)
- `src/app/admin/payments` - finance/admin payment review queue for event registrations
- `src/app/admin/lessons` - lesson program, lesson slot, bulk slot generator, booking window/announcement settings, FCFS roster with waitlist, attendance, and CSV export (`/admin/lessons/export`)
- `src/lib/lessons/booking.ts` - pure helpers for the lesson booking flow (booking phase, queue position, Bangkok time, slot plan generator) with Vitest tests
- `src/app/admin/members` - admin member list, search, add, and edit workflow
- `src/app/member/actions.ts` - member self-registration server action for open events
- `src/app/profile` - member personal profile form
- `supabase/migrations/20260709143000_member_profile_targets_slot_changes.sql` - avatar storage, unit-targeted publishing, and lesson booking change history
- `supabase/migrations/20261106090000_lesson_fcfs_waitlist.sql` - lesson booking window, FCFS queue with waitlist, per-member limit, cancel cutoff, announcement acknowledgement, and booking RPCs
- `supabase/migrations/20261106120000_association_member_directory.sql` - association member fields, monthly import batches, replace-mode finalizer
- `supabase/migrations/20261108090000_competition_scoring_ocr.sql` - competitions + rule version history, append-only `score_entries`, `verified_scores`, append-only `leaderboard_snapshots`, `scorecard_ocr_jobs`, private `scorecards` bucket, member news read policy fix, hot-path indexes
- `supabase/migrations/20261107120000_club_modules_lesson_notifications.sql` - `club_modules` switches + `club_module_enabled()` + module guard triggers, lesson waitlist-promotion / capacity-increase / slot-cancellation notifications (slot cancel also cancels its bookings), in-app inbox (`read_at`, `mark_my_notifications_read()`)
- `supabase/migrations/20261107090000_event_pairing_checkin.sql` - `register_for_event` RPC (event row lock, no overselling, waitlist), waitlist auto-promotion with member notification, pairing groups with capacity trigger, check-in columns, `event_seat_counts` RPC, and the RLS fix that lets finance officers / tournament directors update registration status
- `docs/superpowers/specs/2026-11-06-lesson-fcfs-waitlist-design.md` - design notes for the lesson FCFS/waitlist port from the pea-golf-web prototype
- `src/app/setup` - one-time club admin bootstrap
- `docs/PROJECT_KICKOFF_PLAN.md` - project kickoff plan from the source PRD
- `docs/SUPABASE_SETUP.md` - Supabase environment and migration workflow
- `docs/STAGING_AND_BACKUP.md` - UAT/staging setup, test data scripts, daily database backup (Thai)
- `docs/DATABASE_FOUNDATION_DRAFT.sql` - Supabase foundation schema draft
- `supabase/migrations` - versioned Supabase database migrations
- `.env.example` - required environment variable template

## Design System

Follows the UX/UI audit of 23 Nov 2026. Reuse these instead of per-page hex colours, icons and date code:

- Brand marks: `public/brand/peagc-crest.png` (club crest, used for the sidebar, login, member card, favicon, app icons and share preview) and `public/brand/pea-logo.png` (PEA corporate mark, used only where the organisation is meant). Render them with `ClubCrest` / `PeaLogo` from `src/components/brand.tsx`. App icons live in `src/app/icon.png`, `apple-icon.png`, `favicon.ico`, `opengraph-image.png` and `public/icons/` (manifest in `src/app/manifest.ts`).
- Tokens: `src/app/globals.css` `@theme` — `brand-*`, `gold-500` (decoration / dark text only), `gold-700` (gold button with white text), `ink`, `ink-muted`, `ink-subtle`, `line`, `canvas`, status `success|warning|danger|info|neutral` (+ `-bg`), and the type scale (`text-xs` 13px is the smallest; inputs are 16px). Only Sarabun 400/500/600 are loaded.
- Status colours: `src/lib/status.ts` + `StatusBadge` (`src/components/ui/status-badge.tsx`). Plum is for buttons and the crest, never for status.
- Page chrome: `PageHeader`, button/field class strings in `src/components/ui/styles.ts`, collapsible create forms in `CreatePanel`.
- Formatting: `src/lib/display.ts` — `formatThaiDateShort` (lists), `formatThaiDateLong` (detail pages), `formatThaiDateTime`, `formatThaiTime`, `formatFee` (0 → "ฟรี"), `formatBaht`, `formatPhone` / `phoneHref`.
- Icons: one Lucide icon per meaning in `src/lib/icons.ts`. Admin menu groups and badges: `src/lib/nav.ts`.

## Phase 2–3 (audit 23 Nov 2026)

Built from the UX/UI audit's phases 2–3 (LINE login/notifications were dropped by the club for now).

- **Lessons v2** (`20261123093000_lessons_v2.sql`, `src/lib/lessons/**`): coaches (login = `coach` role), venues and bays, packages + append-only credit ledger, credit taken in the same transaction as the seat, refund before the cutoff / late cancel keeps the credit, waitlist offers that must be confirmed (2 h, instant within 3 h), QR check-in, automatic no-show, "งดเรียนทั้งวัน" with refunds, coach notes. Admin: `/admin/lessons` (ปฏิทิน · คอร์สและแพ็กเกจ · ผู้สอนและสถานที่ · กติกา · ประกาศ, slot drawer, creation wizard with conflict preview, printable QR). Coach portal: `/coach`. Members: `/member/lessons`, `/member/check-in?token=`.
- **Membership and แต้มสะสม** (`20261123094000_membership_points.sql`): every sign-up waits for staff: the card under a waiting member (`src/components/member-review-card.tsx`) compares what they typed with the association directory and the hh69 lesson applications of the same employee code, ticks the sources that are the same person (code and name), and one button approves, fills the unit from the directory and links the ticked lesson credits (`review_lesson_applicants`, migration `20261220100000`; rules in `src/lib/membership/review.ts`; approving returns to the same list with a one-line result and opens nothing, `row=` marks the row, and the edit panel opens only from "แก้ไข", `member=`), lifecycle (ใช้งาน / ใกล้หมดอายุ / หมดอายุ / ระงับ / ลาออก), optional annual fee (`membership_terms`, PromptPay + slip), PDPA consent + data export/deletion request (`/privacy`, `/member/membership`), points ledger awarded by triggers, rewards and redemptions (`/admin/points`).
- **Payments and files** (`20261123091000_phase2_foundation.sql`, `20261123095000_payments_files.sql`): `payment_records.purpose` (event / lesson_package / membership_fee), PromptPay QR with the amount (`src/lib/promptpay.ts`), client-side image compression, magic-byte checks, duplicate-slip blocking (sha256 + bank reference), optional SlipOK auto-check (`SLIPOK_BRANCH_ID`, `SLIPOK_API_KEY`), receipts `/receipts/[paymentId]` (RC2569-000123), slip retention.
- **Platform** (`20261123092000_platform.sql`): role-based admin menus and page guards (`src/lib/auth/roles.ts`, `requireAdminArea`), Ctrl+K palette, member 360 `/admin/members/[memberId]`, edit log `/admin/audit` (`recordAudit` in `src/lib/audit.ts`), directory import preview, monthly revenue chart, UAT badge (`NEXT_PUBLIC_APP_ENV`), `docs/STAGING_AND_BACKUP.md`, daily DB backup workflow.
- **Events and scoring** (`20261123097000_golf_courses_handicap.sql`): courses and tees (par / SI / rating / slope), แต้มต่อชมรม (WHS-style) + Handicap Index ทางการ, auto flights, tee sheet, public event page with share image `/events/[eventId]`, live leaderboard, prizes, keypad score entry, player → marker confirmation, OCR sum checks.
- **Fixes**: `20261123090000_fix_directory_replace_flags.sql` (replace imports no longer flag members who were never linked to the directory), `20261123098000_scope_club_read_policies.sql` (coaches and `member`-role rows can no longer read every member, registration, notification or file).
- **Crons** (`vercel.json`, all need `CRON_SECRET`): `/api/cron/lessons` (offers, no-shows, credit expiry), `/api/cron/membership` (expiry, reminders, directory grace, points expiry), `/api/cron/payments` (slip retention).
- **Applying the migrations**: `npx supabase db push --db-url "$MIGRATION_DATABASE_URL"`, or paste `supabase/snippets/uat-apply-2026-11-23.sql` (20261116090000 plus the eight above, one transaction, records the versions) into the SQL Editor. Until then the new screens show "ฐานข้อมูลยังไม่ได้อัปเดต" and the old flows keep working.
- **UAT status (2026-11-23):** remote project `dlaeluakeqcbizvmosdg` has every migration through `20261123098000` applied (via the Management API); `peagc.vercel.app` deploys from `main`.

## รับสมัครเรียน (public course sign-up, schema `hh69`)

A no-login, first-come-first-served sign-up for golf courses, separate from the member system. It first ran as "half-half-69"; screens and links no longer say that. Staff work project by project (โครงการ = a cohort in the code): each project has its own link, groups, applicants, page text and settings.

- **How a course works**: a project (โครงการ, `hh69.cohorts`) is a course of `session_count` sessions (ครั้ง, default 10). Its rounds are class groups (กลุ่มเรียน): each one meets at one time on its weekdays (`weekdays`: one day, or several such as Monday and Thursday, so 10 sessions twice a week take 5 weeks), from its first session (`starts_at` / `ends_at`) until all sessions are done; `skip_dates` (no-class days such as public holidays) cancel a group's class that day and it meets once more at the end instead. An applicant picks a group, not sessions: booking a group takes a seat in all of its sessions, so `book_rounds` and the seat counts are per group, and `max_per_person` counts groups (default 1). Logic: `src/lib/hh69/series.ts`.
- **Links**: public sign-up is `/enroll/<slug>` (slug = ชื่อลิงก์ set on the project's ตั้งค่าโครงการ tab, e.g. `half-half-70`, unique, a–z 0–9 and hyphens); `/enroll` opens the cohort taking sign-ups now; the first shared link `/half-half-69` (and `?c=<cohort id>`) forwards to `/enroll`. Admin is `/admin/enroll` (project list), `/admin/enroll/new` (create) and `/admin/enroll/<cohort id>?tab=…` (one project; old `?c=<id>&tab=…` links forward there) (PEAGC staff: platform_owner / club_admin / committee); `/admin/half-half-69` redirects there (`next.config.ts`).
- **Admin**: the list shows every project as a card (status, link, groups, seats taken). Inside a project: ภาพรวม = what is left before sign-up opens, seat numbers per group, latest sign-ups; ผู้สมัคร = the applicant table with search, Excel export (`/admin/enroll/export?cohort=<id>`: an .xlsx with sheet ผู้สมัคร, every booking, and sheet กลุ่มเรียน, seats and session dates per group; built with the `xlsx` package already used for imports, text cells stay text so codes keep leading zeros and nothing runs as a formula) and cancelling; ข้อมูลส่วนบุคคล = PDPA clean-up; ตั้งค่าโครงการ = name and link, number of sessions, groups per person, no-class days (tap days on the calendar), registration window (date and time pickers), terms, applicant fields, the page title and contact line of its sign-up page, and deleting a project nobody signed up for. กลุ่มเรียน tab = one group at a time: tap its first session on the calendar (every session of the course is numbered on it, no-class days crossed out), tick more days of the week for twice a week (the first session's day is always on), pick the start and end time, coach, place, seats. Date and time pickers: `src/components/hh69/calendar.tsx` (Thai months, Buddhist-era year with the Christian-era year beside it, Sunday first; checked against the platform calendar for every day of 2026–2032 in `calendar.test.ts`), `pickers.tsx`, `admin-when.tsx`. The export ends with the group's days, number of sessions and every session date.
- **Data**: Postgres schema `hh69` (`supabase/migrations/20261203090000_hh69_lesson_signup.sql`, `20261203100000_hh69_fast_full.sql`, `20261203110000_hh69_weekly_series.sql`, `20261203120000_hh69_anon_read.sql`, `20261204090000_hh69_project_page.sql`, `20261204120000_hh69_test_projects.sql`, `20261205090000_hh69_group_weekdays.sql`): cohorts, rounds, bookings, settings. A seat is taken only by `hh69.book_rounds()` (row locks, all-or-nothing); the optional roster check reads the association directory. `20261203110000` adds `session_count`, `skip_dates` and `slug` (existing cohorts get `course-<id prefix>`; rename them on the รุ่น tab) and returns them from `get_availability`. `20261203120000` gives anon its own read policies on cohorts/rounds (published only): the first ones called `hh69.is_admin()`, which anon may not execute, so every public read failed with 42501. `20261204090000` moves the page title and contact line into each cohort (`page_title`, `contact_text`, copied from `hh69.settings` once); `hh69.settings` is now only the text of pages without a project. `20261204120000` adds `is_test`, `hh69.duplicate_cohort()` (runs as the caller, so the admin policies decide) and `hh69.delete_test_cohort()` (staff only, test projects only). `20261205090000` adds `rounds.weekdays` (empty = only the first session's weekday, so older groups stay weekly), its column grants, and returns/copies it in `get_availability` and `duplicate_cohort`.
- **Setup**: apply the seven hh69 migrations in order (the admin and the public page read `slug`, `session_count` and `skip_dates`; until then `/enroll` shows "not open" and the admin shows "ฐานข้อมูลยังไม่ได้อัปเดต"), then add `hh69` to Supabase → Settings → API → Exposed schemas. One-shot: paste `supabase/snippets/apply-2026-12-03-hh69.sql` into the SQL Editor (all seven, one transaction, records the versions; it skips 090000 if `hh69.cohorts` exists and 110000 if `slug` exists, so it fits any state and a second run changes nothing). Cohorts created before `20261203110000` get a temporary link `course-xxxxxxxx`: rename it on the cohort tab. Bot protection on the confirm button is Vercel BotID (Basic mode): automatic on Vercel, no env vars or dashboard setting. `src/instrumentation-client.ts` protects `POST /enroll/*` (the confirm server action posts to the page) and `src/lib/hh69/bot.ts` checks it; a blocked request shows "ยืนยันตัวตนไม่ผ่าน กรุณาลองใหม่", and if BotID itself fails the confirm goes through (logged). In local dev the check always passes; on Vercel, `curl` to the page's POST is treated as a bot.
- **Copies and test projects**: "ทำสำเนา" on a project's header copies every setting under a new name and link name, and optionally its class groups with every seat free (never the bookings). A test copy (โครงการทดสอบ, `is_test`) is published at once so the sign-up can be tried for real through its own link: `/enroll` never opens a test project, its page and booking picture say it is a test, it is not indexed, and its ตั้งค่าโครงการ tab deletes it together with its test bookings. A plain copy (e.g. next year's course) starts unpublished. The flag can also be ticked on ตั้งค่าโครงการ.
- **One source of data** (`20261221090000_hh69_auto_flow.sql`): staff never copy names or dates between screens. The employee code is the key. A new application in any project links itself to the active member with the same employee code and name (phone may differ; same code with another name waits in "รอจับคู่ผู้สมัครเรียน"; test projects never link) and takes its seats in the group's classes at once; cancelling gives the coming seats back. Saving a group, the course length or the no-class days runs `hh69SyncSchedule` (`src/lib/hh69/schedule-sync.ts` → `hh69.schedule_cohort`), which adds missing classes and moves the ones still ahead; classes that started or have attendance are never changed. กลุ่มเรียน tab lists each group's learners with their member status and moves or swaps them (`hh69.move_booking`). Members see "คาบเรียนของฉัน" on `/member` (`public.my_project_lessons`) even while the lessons module is off, and can fill the next application form from their member data. The lesson calendar and the members page point at projects with learners who have no class or no membership yet (`hh69.schedule_status`). Next year: "ทำสำเนา" → โครงการใหม่ with the first class date; groups keep their weekdays and times. A linking or seating problem never refuses an application; it is logged as a database warning and shows up in those notices. Apply this migration before deploying the code that uses it.
- **Classes outside the schedule** (`20261221100000_hh69_extra_classes.sql`; apply it before deploying the code that uses it): "สร้างรอบเรียน" on `/admin/lessons` has a side for the learners of a sign-up project (`?tab=create&for=project`, `src/components/hh69/admin-project-class.tsx`): pick a whole group or some people, date, time, and either คาบสำรอง (uses one class of credit each, so only learners with credit left) or คาบพิเศษ (`sessions.is_extra`: on top of the course, takes no credit). `hh69.create_project_class` opens the class and seats everyone picked, or changes nothing and says who does not fit and why. A learner marked ขาด gets one class of credit back with "ให้สิทธิ์ชดเชย" on the sessions tab (`hh69.grant_makeup`, `seats.makeup_granted_at`); it can be taken back until it is used. `hh69.seats_used` is the only rule for what counts against the course.
- **วันนี้ใครเรียน** (`public.project_day(day, viewer)`, `src/components/hh69/day-board.tsx`): every project class of one day, any date. Staff: `/admin/lessons?tab=today`, all names with their member status, attendance on the same page, and the club's own rounds below. Instructors: `/coach`, all names; they tick มา / สาย / ขาด there for their own classes (the group's instructor, set for one or all groups under "ผู้สอนประจำกลุ่ม" on the คาบเรียน tab). Lesson staff open the same page inside the admin menu (`src/app/coach/layout.tsx`, `src/components/admin-shell.tsx`) and can tick any class. Learners: `/member/classes`, the classes of their own project with their own name; other seats arrive from the database without a name and show as "ไม่ว่าง". The function checks that the caller holds the role the page asks for. Member status also shows in the project's คาบเรียน and ชั่วโมงเรียน tabs and in the class form.
- **Project classes on the lesson calendar**: each cell shows the class of the course ("5/10"), every learner as first name (nickname) and the instructor, green once every place is taken; hours of the week without a class are drawn low (`gridScale` in `src/lib/lessons/week-grid.ts`). Day and week totals count them. A tap opens the class beside the calendar (`?class=<id>`, `src/components/hh69/class-panel.tsx`): names, member status, phone, มา / สาย / ขาด and the make-up for an absence. Adding or removing people stays on the project's page, linked from the panel. The calendar and วันนี้ refresh themselves every 15 seconds while the tab is visible and nobody is typing (`Hh69AdminAutoRefresh`). A placeholder nickname ("-") is kept in the data and never shown (`src/lib/hh69/nickname.ts`).
- **Edit rows** (`src/components/edit-row.tsx`, used on ผู้สอนและสถานที่): the edit form unfolds only from "แก้ไข", folds again after a save with the row still in view, and stays open when the save is refused. The redirect after a save uses `#<row id>-row`; `#<row id>` alone opens the row.
- **Pairing board** (กระดานจัดคู่, กลุ่มเรียน tab: `src/components/hh69/pair-board.tsx`, `src/lib/hh69/pair-board.ts`): every group on one page, a row per start date and weekdays, a column per time. Drag a name onto another to swap, or onto an empty place to move; on touch screens and with the keyboard tap one name, then the other. The confirm window says who goes where, from which class, and warns when the new group has fewer classes left than the learner's credit. It calls `hh69.move_booking`.
- **Notice when a group changes** (`src/lib/hh69/group-change-notify.ts`, texts in `group-change.ts`): after staff move or swap learners on the pairing board, the learners who moved get an in-app notification with their new day, time, place, coach and next class; those who stay in either group are told that the people changed and their own times did not. No names in either. Only learners linked to a member with a login can be told, so the banner says how many staff must reach themselves. Test projects tell nobody, and a failed notice never undoes the move.
- **ดูแบบสมาชิก**: `/admin/members/<id>/view` shows staff the member's real `/member` page, look-only (`src/components/look-only.tsx`). Staff stay signed in as themselves; `public.member_home_data` returns what the member's own functions return, for the managers and committee of that member's club only. Payments show only to roles that may read them.
- **Learners look after their own classes** (`20261222090000_hh69_self_service.sql`; apply it before deploying the code that uses it). Rules per project under "กติกาสำหรับผู้เรียน" on ตั้งค่าโครงการ (`src/lib/hh69/learner-rules.ts`): switches for moving, cancelling and queueing (all off until staff turn them on), which groups may be used (same start date and weekdays / whole project / sets staff number), hours before a class for each rule, most queues at once, and when check-in opens. The database functions decide (`public.my_class_boards`, `my_take_class`, `my_move_group`, `my_cancel_class`, `my_leave_wait`); the page only shows what they allow. Only a member linked to an application has a board, at `/member/classes/move` (`src/lib/hh69/class-board.ts`), and other learners appear as counts, never by name.
- **Class number per learner** (`20261222110000_hh69_instructor_calendar.sql`, read-only functions, after 20261222090000): "5/10" stands behind each learner's name, because learners of one class may be at different classes (`hh69.class_learners`: classes had or still held, by time; extra, cancelled and made-up absences do not count; `src/lib/hh69/class-learners.ts`). The instructor's page (`/coach`) shows the staff calendar for their own classes (week / month) with a class panel (names, phone, membership, classes left, มา / สาย / ขาด), learners who came or left (`hh69.coach_changes`) and hours that include project classes (`src/lib/hh69/coach-calendar.ts`).
- **Queue and moves** (`hh69.waits`, `hh69.moves`): a place that becomes free, whichever way, goes to the first in line at the end of the same transaction (deferred triggers calling `hh69.fill_round` / `hh69.fill_session`); a group's queue goes before a class's. The learner's old class is given up only when they get the new one. Closer to the class than `waitlist_auto_hours` nothing is automatic: staff see it on the calendar and hand it out on the คิวและประวัติย้าย tab (`src/lib/hh69/waits.ts`). A class cancelled later than `cancel_cutoff_hours` frees the place but keeps the credit used (`seats.credit_kept`); staff can give it back from the history (`hh69.return_late_credit`). A group place that came free too close to a class is kept for the first in line (`hh69._held_places`) and handed out by `hh69.sweep_waits`, which `/api/cron/lessons` calls once a day and a change of the rules calls at once. Every function that gives or frees a place takes one shared lock first (`hh69._lock_places`), before any row lock: keep that order in new functions.
- **Member type decides who teaches** (`20261222170000_member_type_instructor.sql`; apply it before deploying the code that uses it): two types, สมาชิกทั่วไป and ผู้สอน (`member_types.is_instructor`). Sign-up asks for the type (an instructor needs no employee code and no sponsor); it is only a request until staff approve it on the review card, where they see and can change the type. An approved member is changed in รายชื่อสมาชิก > แก้ไข > ประเภทสมาชิก. `public.set_member_type` is the only way in or out (a trigger refuses anything else) and does what follows: instructor row, role `coach` (opens `/coach`), member number. Back to a general member asks who takes over the groups and classes still ahead. The instructor's name and phone follow the member; ผู้สอนและสถานที่ edits only the teaching name, biography, and pause (the number since `20261222200000_instructor_number_always.sql` in รายชื่อสมาชิก only, and every instructor with a login has one). Code: `src/lib/membership/member-type.ts`, `src/components/member-type-fields.tsx`.
- **Looking after project classes** (`20261222190000_project_class_care.sql`; apply it before deploying the code that uses it): a cancelled class tells its learners why, and every learner hears the day before a class (daily job, `hh69.queue_class_reminders`); both only in the app and only for applicants linked to a member. An instructor asks for leave or a stand-in for one class in its panel on `/coach` (`request_class_coach_change`, same queue as the club's rounds); staff approve with a stand-in, or change the instructor of one class in the calendar (`hh69.set_session_coach`). Such a class has `sessions.has_stand_in`, so changing the group's instructor or generating the schedule leaves it alone. Notes per learner and class: `hh69.class_notes`, read by the learner only when `shown`. ภาพรวมวันนี้ and รายงาน count project classes through `public.project_classes`, without names (`src/lib/hh69/project-figures.ts`).
- **A closed day closes project classes too** (`20261222210000_closure_closes_project_classes.sql`; apply it before deploying the code that uses it): "งดเรียนทั้งวัน" (`close_lesson_day`) now also cancels that day's project classes that have not started, through `hh69.cancel_session` (learners get the class back and hear why; the instructor hears too). Closing one venue takes only the classes whose place is written as that venue's name. The result banner and the audit row count the classes. Undo: run the `close_lesson_day` definition from `20261123093000_lessons_v2.sql` again.
- **An instructor's member number is their instructor code** (`20261222150000_instructor_member_code.sql`): database triggers keep `members.member_code` equal to the code while the login is an instructor, give the next code when a login becomes one, and hand the member the next ordinary number when it stops. Staff edit it on the instructor form or in the member's edit form.
- **Instructor codes** (same migration, `src/lib/lessons/coach-code.ts`): `PEAGC-TP/GI-01` (format since `20261222130000_coach_code_tp_gi.sql`) = prefix, type (one type TP/GI for everyone, staff can add more) and a number per type, given in order or typed by staff, unique, on ผู้สอนและสถานที่. The code is built when read (`public.lesson_coach_codes`), so a new prefix changes every code at once.
- **After confirming** (step 5) the applicant taps "บันทึกรูปการจอง": the booking is drawn as a PNG in the browser (`src/lib/hh69/done-image.ts`, Sarabun, club colours, Thai lines broken at word boundaries by `src/lib/hh69/wrap.ts`). Phones get the share sheet (save to photos or send in LINE), computers download it, and the picture also shows on the page to press and hold where neither works.
- Availability is polled every 3 s through `/api/half-half-69/availability` (CDN cache 2 s); `src/proxy.ts` skips `/enroll`, `/half-half-69` and `/api/half-half-69` so polls never run the session proxy.
- Code: `src/lib/hh69/**`, `src/components/hh69/**`, `src/app/enroll/**`, `src/app/half-half-69/**` (forwarder), `src/app/api/half-half-69/**`, `src/app/admin/enroll/**`. Bypass preview: `/enroll/sample?bypass=member` (`&preview=before|closed|test`), `/admin/enroll?bypass=admin`.
- Secrets live in `/.private` (git- and Vercel-ignored); `.env.local` is a symlink into it.

## Notes

- Do not commit real secrets.
- OCR and advanced Rule Builder are intentionally out of the first MVP.
- Critical data such as payments, scores, rules, and published results must be audit logged.
- Remote project `dlaeluakeqcbizvmosdg` (checked 2026-11-15): migrations through `20260711143000` are applied; `20261106090000` onward (lesson FCFS/waitlist, association directory, event pairing/check-in, module switch, competition/OCR, member-code fix) must be applied **before** deploying this code — the app reads their columns and RPCs, and without them lesson slots, the association directory and member sign-up fail. Apply them with `npx supabase db push --db-url "$MIGRATION_DATABASE_URL"` (session pooler URL), or paste the migration files in order into the Supabase SQL Editor and insert their versions into `supabase_migrations.schema_migrations`. Admin pages now show a red "ฐานข้อมูลยังไม่ได้อัปเดต" banner when a query hits a missing column/table instead of rendering an empty list.
- QA round 2 (2026-11-16): `supabase/migrations/20261116090000_unique_member_employee_code.sql` adds a unique index so one employee code belongs to one non-archived member (case and spaces ignored) and syncs `profiles.display_name` to the member's full name. The app already refuses duplicates without it; apply it with the other migrations.
- Before go-live run `node scripts/cleanup-test-data.mjs` (dry run lists TEST/UAT/E2E rows), then `--apply` to archive them; `--ban=email,...` also blocks sign-in for named test accounts. A JSON copy of every archived row is written first (git-ignored).
- Test-account passwords are no longer in the repository. `scripts/seed-e2e-members.mjs` and `scripts/verify-e2e.mjs` read `E2E_*_PASSWORD` from `.env.local`. Passwords that were committed earlier stay in git history, so change those accounts' passwords (`/account/password` while signed in).
- Password reset: `/forgot-password` sends a Supabase recovery link to `/auth/confirm?next=/account/password`. Add the production URL to Supabase Auth → URL Configuration → Redirect URLs, and configure custom SMTP (Auth → SMTP) — the built-in mailer only delivers to project team addresses and is heavily rate limited.
- `scripts/repair-corrupted-thai.mjs` repairs the seeded test accounts whose Thai text was stored as `???` (dry run by default, `--apply` to write). New input is guarded: forms and the directory import reject text that is already `???`/`�`, and CSV uploads saved by Thai Excel (Windows-874) are decoded correctly.
- Sarabun is bundled from `src/app/fonts/` via `next/font/local` (OFL licence included) so builds do not depend on reaching Google Fonts.
- Unit tests: `npm test` (Vitest).
