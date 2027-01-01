import { formatPhone } from "@/lib/display";
import { type EntryValues, entryFieldLabels } from "@/lib/entries/input";

/** Label and value, one row each. Rows without a value are left out. */
export function DataList({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <dl className="divide-y divide-line rounded-lg border border-line">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div className="grid gap-0.5 px-3 py-2 sm:grid-cols-[12rem_1fr] sm:gap-3" key={label}>
            <dt className="text-sm font-medium text-ink-muted">{label}</dt>
            <dd className="break-words text-base tabular-nums text-ink">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** What was typed on the entry form, before sending and on the entrant's own page. */
export function EntryDataList({ values }: { values: EntryValues }) {
  return (
    <DataList
      rows={[
        ["ชื่อ-นามสกุล", [values.title_prefix, values.first_name, values.last_name].filter(Boolean).join(" ")],
        [entryFieldLabels.employee_code, values.employee_code],
        [entryFieldLabels.phone, values.phone && formatPhone(values.phone)],
        [entryFieldLabels.association_code, values.association_code],
        [entryFieldLabels.department, values.department],
        [entryFieldLabels.division, values.division],
        [entryFieldLabels.handicap, values.handicap],
      ]}
    />
  );
}
