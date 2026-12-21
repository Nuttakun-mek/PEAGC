"use client";

import { useEffect, useRef } from "react";

/**
 * A list row that unfolds its edit form when staff press "แก้ไข", and folds again once the form is
 * saved: the banner says what happened and the row stays where it is. A refused save keeps it open,
 * so it can be corrected.
 *
 * The page passes `version` (a new value on every server render) and `failed` (the status it shows
 * is an error), as for CreateDrawer. `#<id>` in the URL still opens the row (LessonsOpenHash); the
 * redirect after a save uses `#<id>-row`, which brings the row into view without opening it.
 */
export function EditRow({ children, failed, id, summary, summaryClassName, version }: {
  children: React.ReactNode;
  failed: boolean;
  id: string;
  summary: React.ReactNode;
  summaryClassName: string;
  version: number | string;
}) {
  const rowRef = useRef<HTMLDetailsElement>(null);
  const submitted = useRef(false);

  // A redirect to another query string remounts the row folded; to the same one (saved twice in a
  // row) it does not, so the row folds itself on the answer to its own submit.
  useEffect(() => {
    if (!submitted.current || !rowRef.current) return;
    submitted.current = false;
    rowRef.current.open = failed;
  }, [failed, version]);

  return (
    <details
      className="group scroll-mt-24"
      id={id}
      onSubmit={() => {
        submitted.current = true;
      }}
      ref={rowRef}
    >
      <summary className={`scroll-mt-24 ${summaryClassName}`} id={`${id}-row`}>
        {summary}
      </summary>
      {children}
    </details>
  );
}
