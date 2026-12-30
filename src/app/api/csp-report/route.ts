import { type ScriptReport, scriptReport } from "@/lib/security/script-report";
import { createAdminClient } from "@/lib/supabase/admin";
import { logDbError } from "@/lib/supabase/errors";

const MAX_BYTES = 16 * 1024;
const REPEAT_MS = 10 * 60_000;

/** What this server wrote lately: one page can send the same report many times. */
const written = new Map<string, number>();

function isNew(report: ScriptReport, now = Date.now()) {
  const key = `${report.directive} ${report.blocked} ${report.page}`;
  if (now - (written.get(key) ?? -Infinity) < REPEAT_MS) return false;
  if (written.size > 500) written.clear();
  written.set(key, now);
  return true;
}

/**
 * Browsers post here what the script policy would have stopped (src/lib/security/script-policy.ts).
 * Anyone can call it, so it keeps little: no query strings, ids or names, a limited number of
 * different lines (the database function), and the answer is always empty.
 */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) <= MAX_BYTES) {
    const text = await request.text();
    const report = text.length <= MAX_BYTES ? scriptReport(text, request.headers.get("host") ?? "") : null;
    if (report && isNew(report)) {
      const { error } = await createAdminClient().rpc("add_script_policy_report", {
        p_blocked: report.blocked,
        p_directive: report.directive,
        p_page: report.page,
        p_source: report.source,
      });
      if (error) logDbError("csp-report", error);
    }
  }
  return new Response(null, { status: 204 });
}
