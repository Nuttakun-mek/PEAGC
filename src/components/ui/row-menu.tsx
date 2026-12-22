"use client";

import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export type RowMenuItem = {
  /** read out instead of the label, e.g. with the member's name */
  ariaLabel?: string;
  /** plain <a> (tel:, downloads) instead of a Next link */
  external?: boolean;
  href: string;
  icon?: ReactNode;
  label: string;
  prefetch?: boolean;
};

/**
 * "⋯" beside a row's main button: the row's other links in a small popup (a disclosure, so each
 * entry stays a link). Opens with Enter/Space or a tap, moves with the arrow keys, closes with
 * Escape, a tap outside or Tab past the last entry. 44 px tall on phones.
 */
export function RowMenu({ items, label }: { items: RowMenuItem[]; /** e.g. "ตัวเลือกเพิ่มเติม สมชาย ใจดี" */ label: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const links = () => Array.from(rootRef.current?.querySelectorAll<HTMLAnchorElement>("[data-row-menu-item]") ?? []);
    links()[0]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onFocus = (event: FocusEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  if (!items.length) return null;

  return (
    <div
      className="relative shrink-0"
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
          buttonRef.current?.focus();
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const links = Array.from(rootRef.current?.querySelectorAll<HTMLAnchorElement>("[data-row-menu-item]") ?? []);
        const at = links.indexOf(document.activeElement as HTMLAnchorElement);
        const step = event.key === "ArrowDown" ? 1 : -1;
        links[(at + step + links.length) % links.length]?.focus();
      }}
      ref={rootRef}
    >
      <button
        aria-controls={open ? listId : undefined}
        aria-expanded={open}
        aria-label={label}
        className={`inline-flex size-11 items-center justify-center rounded-lg border border-line bg-white text-ink-muted transition hover:border-brand-600 hover:bg-brand-50 hover:text-brand-600 md:size-9 ${open ? "border-brand-600 bg-brand-50 text-brand-600" : ""}`}
        onClick={() => setOpen((value) => !value)}
        ref={buttonRef}
        title="ตัวเลือกเพิ่มเติม"
        type="button"
      >
        <MoreHorizontal aria-hidden="true" className="size-5" />
      </button>
      {open ? (
        <ul
          className="absolute right-0 top-full z-20 mt-1 grid min-w-52 gap-0.5 rounded-xl border border-line bg-white p-1.5 shadow-lg"
          id={listId}
        >
          {items.map((item) => {
            const className =
              "flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-ink outline-none transition hover:bg-brand-50 hover:text-brand-600 focus-visible:bg-brand-50 focus-visible:text-brand-600 md:min-h-10";
            const content = (
              <>
                {item.icon ? <span className="flex size-4 shrink-0 items-center text-ink-subtle">{item.icon}</span> : null}
                <span className="min-w-0">{item.label}</span>
              </>
            );
            return (
              <li key={item.href}>
                {item.external ? (
                  <a aria-label={item.ariaLabel} className={className} data-row-menu-item="" href={item.href} onClick={() => setOpen(false)}>
                    {content}
                  </a>
                ) : (
                  <Link aria-label={item.ariaLabel} className={className} data-row-menu-item="" href={item.href} onClick={() => setOpen(false)} prefetch={item.prefetch}>
                    {content}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
