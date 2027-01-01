// PDPA: a turned-down application is kept this many days, then the daily membership job erases its
// personal data (public.erase_rejected_applicants, migration 20261224140000; the same number is in
// public.rejected_applicant_keep_days()).
export const REJECTED_KEEP_DAYS = 90;

/** The Bangkok day ("YYYY-MM-DD") from which the job erases an application turned down at `archivedAt`. */
export function rejectedEraseDate(archivedAt: string, keepDays = REJECTED_KEEP_DAYS) {
  const due = new Date(new Date(archivedAt).getTime() + keepDays * 86_400_000);
  // The job runs at 01:00 Bangkok and erases rows older than 90 days at that moment: the first run
  // after `due` is the next 01:00 Bangkok, which is the Bangkok date of due + 23 hours.
  return new Date(due.getTime() + 7 * 3_600_000 + 23 * 3_600_000).toISOString().slice(0, 10);
}
