import type { LucideIcon } from "lucide-react";

import { card } from "@/components/ui/styles";
import type { StatusTone } from "@/lib/status";

const iconTone: Record<StatusTone, string> = {
  danger: "text-danger",
  info: "text-info",
  neutral: "text-ink-subtle",
  success: "text-success",
  warning: "text-warning",
};

/** One card that says where things stand, what that means and what to press. */
export function EntryNotice({
  actions,
  children,
  icon: Icon,
  title,
  tone = "neutral",
}: {
  /** Buttons, the main one first. */
  actions?: React.ReactNode;
  children?: React.ReactNode;
  icon: LucideIcon;
  title: string;
  tone?: StatusTone;
}) {
  return (
    <section className={`${card} mt-4`}>
      <Icon aria-hidden="true" className={`size-8 ${iconTone[tone]}`} />
      <h2 className="mt-3 text-h2 font-semibold text-ink">{title}</h2>
      {children ? <div className="mt-1 grid gap-2 text-base text-ink-muted">{children}</div> : null}
      {actions ? <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">{actions}</div> : null}
    </section>
  );
}
