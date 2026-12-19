"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Opens what the URL hash points at, on every admin page: `#create` opens the page's first
 * "+ เพิ่ม…" panel (CreatePanel, or the CreateDrawer button), any other `#id` opens that `<details>`
 * row. Used by the quick actions in the search palette and by links that land on one row.
 */
export function PlatformOpenHash() {
  const pathname = usePathname();

  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      // Pages whose add form opens in a side panel (CreateDrawer) instead of a fold-out section.
      const drawerButton = id === "create" ? document.querySelector<HTMLButtonElement>("button[data-create-drawer]") : null;
      if (drawerButton && !document.querySelector("details[data-create-panel]")) {
        if (!document.querySelector(".side-drawer[open]")) drawerButton.click();
        return;
      }
      const target =
        id === "create" ? document.querySelector<HTMLDetailsElement>("details[data-create-panel]") : document.getElementById(id);
      if (!(target instanceof HTMLDetailsElement)) return;
      if (!target.open) target.open = true;
      if (id === "create") {
        target.scrollIntoView({ block: "start" });
        target.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
      }
    };
    open();
    // The new page's content can commit a frame after the URL changes.
    const frame = window.requestAnimationFrame(open);
    window.addEventListener("hashchange", open);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", open);
    };
  }, [pathname]);

  return null;
}
