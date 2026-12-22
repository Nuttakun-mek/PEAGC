"use client";

import { useState } from "react";

import { Hh69AdminDuplicateButton } from "@/components/hh69/admin-duplicate";
import { fieldInputClass, fieldLabel } from "@/components/ui/styles";
import type { Hh69CopyKind } from "@/lib/hh69/admin";

export type Hh69CopySource = { id: string; suggestions: Record<Hh69CopyKind, { slug: string; title: string }>; title: string };

/**
 * "ทำสำเนาจากโครงการเดิม" on the new-project page: pick a project, then the same "ทำสำเนา" dialog
 * as on a project's page, set for a new project (not a test one).
 */
export function Hh69CopyFromProject({ disabled, returnTo, sources }: { disabled: boolean; returnTo: string; sources: Hh69CopySource[] }) {
  const [id, setId] = useState(sources[0]?.id ?? "");
  const source = sources.find((item) => item.id === id) ?? sources[0];
  if (!source) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <label className="block min-w-0">
        <span className={fieldLabel}>ตั้งต้นจากโครงการ</span>
        <select className={fieldInputClass("md")} onChange={(event) => setId(event.target.value)} value={source.id}>
          {sources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      {/* Keyed by the project: the dialog's suggested name and link follow the choice. */}
      <Hh69AdminDuplicateButton
        cohortId={source.id}
        cohortTitle={source.title}
        defaultKind="copy"
        disabled={disabled}
        key={source.id}
        label="ทำสำเนาจากโครงการนี้"
        returnTo={returnTo}
        suggestions={source.suggestions}
      />
    </div>
  );
}
