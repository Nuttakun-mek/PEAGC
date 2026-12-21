"use client";

import { useState } from "react";

/**
 * Shows a page as it is but lets nothing on it be used: controls are disabled by the fieldset, links
 * to other pages and form posts are stopped. Links within the page and <details> still work.
 */
export function LookOnly({ children, note }: { children: React.ReactNode; note: string }) {
  const [blocked, setBlocked] = useState(0);
  const stop = (event: React.SyntheticEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setBlocked((count) => count + 1);
  };
  return (
    <div
      data-look-only
      onClickCapture={(event) => {
        const anchor = (event.target as HTMLElement).closest("a");
        if (anchor && !anchor.getAttribute("href")?.startsWith("#")) stop(event);
      }}
      onSubmitCapture={stop}
    >
      <fieldset className="contents" disabled>
        {children}
      </fieldset>
      <p
        className={blocked ? "fixed inset-x-4 bottom-20 z-50 mx-auto w-fit animate-none rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-card lg:bottom-6" : "sr-only"}
        role="status"
      >
        {blocked ? note : ""}
      </p>
    </div>
  );
}
