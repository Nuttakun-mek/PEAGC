// Small shared bits of the sign-up admin screens (/admin/enroll) (server-safe, no client code).

export const hh69CheckboxClass = "mt-0.5 size-5 shrink-0 accent-brand-600";
export const hh69SectionTitle = "text-h3 font-semibold text-ink";
/** A checkbox row with its label; the whole row is the touch target. */
export const hh69CheckRow = "flex min-h-11 items-start gap-3 rounded-lg border border-line px-3 py-3 text-sm font-medium text-ink";

export function Hh69Required() {
  return (
    <span aria-hidden="true" className="ml-0.5 text-danger">
      *
    </span>
  );
}
