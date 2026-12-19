import { ClubCrest } from "@/components/brand";

/** Top of /enroll/<link name>: crest, the page title from hh69.settings and the cohort name. */
export function Hh69PublicHeader({ children, cohortTitle, pageTitle }: { children?: React.ReactNode; cohortTitle?: string | null; pageTitle: string }) {
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex w-full max-w-2xl items-center gap-3 px-4 py-3">
        <ClubCrest priority size={48} />
        <div className="min-w-0">
          <h1 className="text-h3 font-semibold text-brand-600 sm:text-h2">{pageTitle}</h1>
          {cohortTitle ? <p className="text-sm text-ink-muted">{cohortTitle}</p> : null}
        </div>
      </div>
      {children}
    </header>
  );
}
