"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useRef } from "react";

import { type ButtonVariant, type ControlSize, buttonClass } from "@/components/ui/styles";

const SUBMITTED_KEY = "peagc:create-drawer";
/** A submit older than this is not the one the current page answers. */
const SUBMITTED_TTL_MS = 120_000;

function markSubmitted(title: string) {
  try {
    sessionStorage.setItem(SUBMITTED_KEY, JSON.stringify({ at: Date.now(), title }));
  } catch {
    // Storage blocked: the panel then simply closes after the save, as a fold-out did.
  }
}

/** True once if this panel's form was the last one submitted (and recently). */
function takeSubmitted(title: string) {
  try {
    const raw = sessionStorage.getItem(SUBMITTED_KEY);
    if (!raw) return false;
    const entry = JSON.parse(raw) as { at?: number; title?: string };
    if (entry.title !== title) return false;
    sessionStorage.removeItem(SUBMITTED_KEY);
    return typeof entry.at === "number" && Date.now() - entry.at < SUBMITTED_TTL_MS;
  } catch {
    return false;
  }
}

/**
 * "+ เพิ่ม…" button that opens an add form in a panel sliding in from the right (full width on
 * phones), so the list under it stays where it is. It replaces CreatePanel's fold-out section on
 * pages where the button sits in the list's own header.
 *
 * The page passes `version` (a new value on every server render) and `failed` (the status the
 * page shows is an error). After a submit from this panel, the next render closes it, unless the
 * save was refused: then it is open next to the error banner, so the admin can correct and send
 * again. Panels the admin did not submit from are left alone.
 */
export function CreateDrawer({
  children,
  failed,
  hint,
  label,
  size = "md",
  title,
  variant = "primary",
  version,
}: {
  children: React.ReactNode;
  failed: boolean;
  /** one line under the title, e.g. which fields the form asks for */
  hint?: string;
  /** button text, e.g. "เพิ่มคอร์ส" */
  label: string;
  size?: ControlSize;
  /** panel title, e.g. "เพิ่มคอร์สเรียน" */
  title: string;
  variant?: ButtonVariant;
  version: number | string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Runs after every server render (`version`). A redirect that changes the query string
  // remounts the page, so "this panel was submitted" is kept in sessionStorage, not in state.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !takeSubmitted(title)) return;
    if (failed) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [failed, title, version]);

  return (
    <>
      <button className={`${buttonClass(variant, size)} w-fit shrink-0`} data-create-drawer="" onClick={() => dialogRef.current?.showModal()} type="button">
        <Plus className="size-4" aria-hidden="true" />
        {label}
      </button>
      <dialog
        aria-label={title}
        className="side-drawer"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
        onSubmit={() => markSubmitted(title)}
        ref={dialogRef}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-h3 font-semibold text-ink">{title}</p>
            {hint ? <p className="mt-0.5 text-sm text-ink-subtle">{hint}</p> : null}
          </div>
          <button
            aria-label="ปิด"
            className="-m-1 flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-subtle transition hover:bg-neutral-bg hover:text-ink"
            onClick={() => dialogRef.current?.close()}
            type="button"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 text-left">{children}</div>
      </dialog>
    </>
  );
}
