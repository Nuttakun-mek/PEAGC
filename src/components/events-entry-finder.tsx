"use client";

import { fieldInputClass, fieldLabel } from "@/components/ui/styles";
import { appIcons } from "@/lib/icons";

/**
 * Search box and view buttons above a staff list of an event (check-in desk, entries). Whoever is
 * looked for is searched among everybody, whatever view was chosen before.
 */
export function EventsEntryFinder({
  found,
  onType,
  onView,
  typed,
  view,
  views,
}: {
  /** People the search finds. */
  found: number;
  onType: (typed: string) => void;
  onView: (key: string) => void;
  typed: string;
  view: string;
  views: { count: number; key: string; label: string }[];
}) {
  const SearchIcon = appIcons.search;
  return (
    <>
      <form onSubmit={(event) => event.preventDefault()} role="search">
        <label className="block max-w-xl">
          <span className={fieldLabel}>ค้นหาผู้สมัคร</span>
          <span className="relative mt-1.5 block">
            <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-subtle" />
            <input
              autoComplete="off"
              className={`${fieldInputClass("lg", { margin: false })} pl-11`}
              onChange={(event) => onType(event.target.value)}
              // The next person: tapping the box is enough, the old search is typed over.
              onFocus={(event) => event.target.select()}
              placeholder="ชื่อ รหัส เบอร์โทร หรือเลขใบสมัคร"
              type="search"
              value={typed}
            />
          </span>
        </label>
      </form>
      {typed.trim() ? (
        <p aria-live="polite" className="text-sm text-ink-muted">
          พบ <span className="tabular-nums">{found}</span> คน จากทุกสถานะ
        </p>
      ) : (
        <div aria-label="มุมมองรายชื่อ" className="flex flex-wrap gap-2" role="group">
          {views.map(({ count, key, label }) => (
            <button
              aria-pressed={key === view}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition ${key === view ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line bg-white text-ink-muted hover:border-brand-600 hover:text-brand-600"}`}
              key={key}
              onClick={() => onView(key)}
              type="button"
            >
              {label} <span className="tabular-nums">{count}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
