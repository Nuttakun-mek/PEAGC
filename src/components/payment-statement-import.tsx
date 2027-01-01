"use client";

import { FileSpreadsheet } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { type StatementPreview, previewStatement, saveStatement } from "@/app/admin/payments/statement/actions";
import { StatusBanner } from "@/components/status-banner";
import { buttonClass, fieldHint, fieldInput, fieldLabel } from "@/components/ui/styles";
import { formatBaht, formatThaiDate } from "@/lib/display";
import { appIcons } from "@/lib/icons";
import { type StatementColumn, statementColumns } from "@/lib/payments/statement";
import { statementLineWhen } from "@/lib/payments/slip-checks";

/** The hosting platform takes about 4.5 MB per request; the server checks the same limit. */
const MAX_BYTES = 4 * 1024 * 1024;

const columnLabels: Record<StatementColumn, string> = {
  amount: "เงินเข้า",
  counterparty: "ผู้โอน",
  date: "วันที่",
  description: "รายละเอียด",
  direction: "เข้าหรือออก",
  reference: "เลขอ้างอิง",
  time: "เวลา",
};

const count = (value: number) => value.toLocaleString("th-TH");

/**
 * Statement file → what the system understood of it → store. The columns are guessed and can be
 * corrected; each change reads the file again on the server, and nothing is stored before the
 * person presses the button.
 */
export function PaymentStatementImport({ disabled }: { disabled?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [pending, startTransition] = useTransition();

  function read(columns?: StatementPreview["columns"]) {
    if (!formRef.current) return;
    const formData = new FormData(formRef.current);
    // A new file starts with guessed columns again.
    for (const column of statementColumns) {
      if (columns) formData.set(`column-${column}`, String(columns[column] ?? ""));
      else formData.delete(`column-${column}`);
    }
    setMessage("");
    startTransition(async () => {
      try {
        const answer = await previewStatement(formData);
        if ("preview" in answer) setPreview(answer.preview);
        else {
          setPreview(null);
          setMessage(answer.message);
        }
      } catch (error) {
        unstable_rethrow(error);
        setMessage("อ่านไฟล์ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วเลือกไฟล์อีกครั้ง");
      }
    });
  }

  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setPreview(null);
    setMessage("");
    if (!file) return;
    if (file.size > MAX_BYTES) {
      event.target.value = "";
      setMessage("ไฟล์ใหญ่เกิน 4 MB เลือกช่วงวันที่ให้สั้นลงแล้วดาวน์โหลดใหม่");
      return;
    }
    read();
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !preview?.incoming) return;
    const formData = new FormData(event.currentTarget);
    setMessage("");
    setSaving(true);
    startTransition(async () => {
      try {
        setMessage((await saveStatement(formData)).message);
      } catch (error) {
        unstable_rethrow(error);
        setMessage("นำเข้าไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดอีกครั้ง");
      }
      setSaving(false);
    });
  }

  return (
    <form className="grid gap-4" onSubmit={submit} ref={formRef}>
      <label className="block min-w-0">
        <span className={fieldLabel}>ไฟล์รายการเดินบัญชี (CSV หรือ Excel)</span>
        <input
          accept=".csv,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="mt-1.5 block w-full rounded-lg border border-line bg-white px-3 py-2 text-ink file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:font-semibold file:text-brand-600"
          disabled={disabled}
          name="file"
          onChange={choose}
          type="file"
        />
        <span className={fieldHint}>ดาวน์โหลดจากเว็บหรือแอปของธนาคาร ระบบเก็บเฉพาะเงินเข้า ไม่เก็บเงินออกและยอดคงเหลือ</span>
      </label>

      <div aria-live="polite" className="empty:hidden">
        {pending && !saving ? <p className="text-sm text-ink-muted">กำลังอ่านไฟล์...</p> : null}
      </div>

      {preview ? (
        <div className="grid gap-4 rounded-xl border border-line bg-canvas p-4">
          <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
            <FileSpreadsheet aria-hidden="true" className="size-5 shrink-0 text-brand-600" />
            ตรวจก่อนนำเข้า
          </h3>
          <p aria-live="polite" className="text-sm text-ink">
            {preview.incoming ? (
              <>
                {preview.from === preview.to ? formatThaiDate(preview.from) : `${formatThaiDate(preview.from)} ถึง ${formatThaiDate(preview.to)}`} · เงินเข้า{" "}
                <span className="font-semibold tabular-nums">{count(preview.incoming)}</span> รายการ เป็นรายการใหม่ <span className="font-semibold tabular-nums">{count(preview.fresh)}</span> รายการ
                {preview.other ? <span className="text-ink-muted"> · ข้ามเงินออกและแถวอื่น {count(preview.other)} แถว</span> : null}
                {preview.unreadable ? <span className="text-ink-muted"> · ข้ามแถวที่ไม่มีวันที่ {count(preview.unreadable)} แถว</span> : null}
              </>
            ) : (
              "ยังไม่พบเงินเข้าในไฟล์นี้ เลือกคอลัมน์วันที่และเงินเข้าให้ถูกก่อน"
            )}
          </p>
          {preview.bothWays && preview.incoming ? (
            <StatusBanner tone="warning">ไฟล์นี้ไม่บอกว่าเงินเข้าหรือออก ถ้ามีเงินออกปนอยู่ ให้เลือกคอลัมน์ “{columnLabels.direction}” หรือเลือกคอลัมน์ที่มีเฉพาะเงินเข้า</StatusBanner>
          ) : null}

          {preview.lines.length ? (
            <div className="overflow-x-auto rounded-lg border border-line bg-white">
              <table className="min-w-full text-sm">
                <caption className="sr-only">ตัวอย่างเงินเข้าที่อ่านได้</caption>
                <thead className="bg-canvas text-left text-xs text-ink-subtle">
                  <tr>
                    {["วันเวลา", "เงินเข้า", "ผู้โอนและรายละเอียด", "เลขอ้างอิง"].map((title) => (
                      <th className="whitespace-nowrap px-3 py-2 font-medium" key={title} scope="col">
                        {title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-ink">
                  {preview.lines.map((line) => (
                    <tr key={line.key}>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{statementLineWhen(line)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{formatBaht(line.amount)}</td>
                      <td className="min-w-48 px-3 py-2">{[line.counterparty, line.description].filter(Boolean).join(" · ") || "ไม่มี"}</td>
                      <td className="px-3 py-2 tabular-nums">{line.reference ?? "ไม่มี"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <details
            className="rounded-lg border border-line bg-white"
            // Opens by itself when the guess needs help, and stays open while somebody corrects it.
            ref={(element) => {
              if (element && (!preview.incoming || preview.bothWays)) element.open = true;
            }}
          >
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-ink">อ่านผิดช่อง เลือกคอลัมน์เอง</summary>
            <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 lg:grid-cols-3">
              {statementColumns.map((column) => (
                <label className="block min-w-0" key={column}>
                  <span className={fieldLabel}>{columnLabels[column]}</span>
                  <select
                    className={fieldInput}
                    name={`column-${column}`}
                    onChange={(event) => {
                      const columns = { ...preview.columns, [column]: event.target.value ? Number(event.target.value) : undefined };
                      setPreview({ ...preview, columns });
                      read(columns);
                    }}
                    value={preview.columns[column] ?? ""}
                  >
                    <option value="">{column === "date" || column === "amount" ? "เลือกคอลัมน์" : "ไม่มีในไฟล์"}</option>
                    {preview.choices.map((choice) => (
                      <option key={choice.index} value={choice.index}>
                        {choice.label}
                        {choice.sample ? ` (${choice.sample.slice(0, 24)})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>

          <button aria-busy={saving || undefined} className={`${buttonClass("primary", "lg")} w-full sm:w-fit`} disabled={pending || !preview.incoming} type="submit">
            <appIcons.upload aria-hidden="true" className="size-5" />
            {saving ? "กำลังนำเข้า..." : preview.fresh ? `นำเข้า ${count(preview.fresh)} รายการ` : "นำเข้า (ไม่มีรายการใหม่)"}
          </button>
        </div>
      ) : null}
      {message ? <StatusBanner tone="error">{message}</StatusBanner> : null}
    </form>
  );
}
