<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Reuse before you write

Small helpers, sign-in checks and patterns have been written again and again here. Before you add one, search for it (`git grep`) and use the shared one, even when the file next to yours still has its own copy: those copies are leftovers, not the pattern to follow.

| For | Use |
|---|---|
| Staff only: who is signed in, which club, which roles | `requireStaffClub` (actions, pages) or `getStaffClub` (route handlers), `src/lib/auth/staff.ts`, with `rolesForArea` from `src/lib/auth/roles.ts` |
| An id from a form or a URL | `isUuid`, `src/lib/lessons/admin.ts` |
| Audit row | `recordAudit`, `src/lib/audit.ts` |
| A query that failed | `logDbError` and `failureStatus`, `src/lib/supabase/errors.ts` |
| A list that can pass 1,000 rows | `fetchAllRows`, `src/lib/supabase/fetch-all.ts` |
| CSV download | `toCsv` and `csvResponseInit`, `src/lib/csv.ts` |
| Today in Thailand | `bangkokToday`, `src/lib/membership/lifecycle.ts` |

# The database is never behind the code

Migrations are applied before a deploy. Do not add a way around a column, table or function that might be missing: a failed query is an error like any other.
