import { AlertTriangle } from "lucide-react";
import Link from "next/link";

import type { EntryProblem } from "@/lib/entries/answer";

/** Why a form was not sent, next to its button; with the way out when there is one. */
export function ProblemNotice({ problem, signInTo }: { problem: EntryProblem | null; /** Where to come back to after signing in. */ signInTo?: string }) {
  if (!problem) return null;
  const link = problem.help === "lookup" ? { href: "/apply", label: "ดูสถานะใบสมัคร" } : problem.help === "sign-in" ? { href: `/login?next=${signInTo}`, label: "เข้าสู่ระบบ" } : null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-bg px-3 py-2.5 text-sm font-medium text-danger" role="alert">
      <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p>{problem.message}</p>
        {link ? (
          <Link className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4" href={link.href}>
            {link.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
