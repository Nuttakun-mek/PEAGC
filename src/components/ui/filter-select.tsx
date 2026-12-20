"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/**
 * Filter that applies as soon as it is changed (no "แสดง" button): sets one URL parameter and
 * keeps the others. The first option says what is filtered ("ทุกคอร์ส"), so it needs no label.
 */
export function FilterSelect({
  allLabel,
  label,
  name,
  options,
  resets = [],
  value,
}: {
  /** empty option, e.g. "ทุกคอร์ส" */
  allLabel: string;
  label: string;
  name: string;
  options: ReadonlyArray<{ label: string; value: string }>;
  /** other parameters to drop when this one changes, e.g. the page number */
  resets?: readonly string[];
  value: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  return (
    <select
      aria-busy={pending || undefined}
      aria-label={label}
      className={`h-10 w-auto rounded-lg border border-line bg-white pl-3 text-ink outline-none transition focus:border-brand-600 focus:ring-4 focus:ring-brand-600/10 max-w-56 shrink-0 ${value ? "border-brand-600 bg-brand-50 font-semibold" : ""} ${pending ? "opacity-60" : ""}`}
      onChange={(event) => {
        const next = new URLSearchParams(params);
        for (const key of ["status", ...resets]) next.delete(key);
        if (event.target.value) next.set(name, event.target.value);
        else next.delete(name);
        startTransition(() => router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
      }}
      value={value}
    >
      <option value="">{allLabel}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
