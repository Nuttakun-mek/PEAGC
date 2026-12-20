"use client";

import { useMemo, useState } from "react";

import { fieldHint, fieldLabel, fieldTextarea } from "@/components/ui/styles";
import { type Hh69TermsBlock, hh69InlineParts, hh69NormalizeTerms, hh69ParseTerms } from "@/lib/hh69/admin";

function Inline({ text }: { text: string }) {
  return (
    <>
      {hh69InlineParts(text).map((part, index) =>
        part.bold ? (
          <strong className="font-semibold" key={index}>
            {part.text}
          </strong>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** Read-only rendering of the terms (text only, never HTML from the admin). */
export function Hh69AdminTermsPreview({ blocks }: { blocks: Hh69TermsBlock[] }) {
  if (!blocks.length) return <p className="text-sm text-ink-subtle">ยังไม่มีข้อกำหนด</p>;
  return (
    <div className="grid gap-3 text-sm leading-6 text-ink">
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          return block.level === 2 ? (
            <h3 className="text-h3 font-semibold text-ink" key={index}>
              <Inline text={block.text} />
            </h3>
          ) : (
            <h4 className="text-base font-semibold text-ink" key={index}>
              <Inline text={block.text} />
            </h4>
          );
        }
        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List className={`grid gap-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`} key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline text={item} />
                </li>
              ))}
            </List>
          );
        }
        return (
          <p className="whitespace-pre-line" key={index}>
            <Inline text={block.text} />
          </p>
        );
      })}
    </div>
  );
}

/**
 * Terms textarea with a live preview. Saving changed terms makes a new version (database trigger),
 * so anyone who accepted the old one is sent back to read and accept again.
 */
export function Hh69AdminTermsEditor({ defaultValue, disabled, version }: { defaultValue: string; disabled?: boolean; version: number | null }) {
  const [text, setText] = useState(defaultValue);
  const blocks = useMemo(() => hh69ParseTerms(text), [text]);
  const changed = hh69NormalizeTerms(text) !== hh69NormalizeTerms(defaultValue);

  return (
    <div className="grid gap-3">
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="block">
          <span className={fieldLabel}>ข้อกำหนดและเงื่อนไข</span>
          <textarea
            className={`${fieldTextarea} max-sm:h-56`}
            disabled={disabled}
            name="termsMd"
            onChange={(event) => setText(event.target.value)}
            placeholder={"# ข้อกำหนดการสมัคร\n1. สมัครได้เฉพาะพนักงาน กฟภ.\n2. จองได้คนละ 1 รอบ"}
            rows={14}
            value={text}
          />
          <span className={fieldHint}># หัวข้อ · - รายการ · 1. รายการมีเลข · **ตัวหนา** · เว้นหนึ่งบรรทัดเพื่อขึ้นย่อหน้าใหม่</span>
        </label>
        <div>
          <p className={fieldLabel}>ตัวอย่างที่ผู้สมัครเห็น</p>
          <div className="mt-1.5 max-h-96 overflow-y-auto rounded-lg border border-line bg-canvas p-4">
            <Hh69AdminTermsPreview blocks={blocks} />
          </div>
        </div>
      </div>
      {version !== null ? (
        <p className={`rounded-lg px-3 py-2 text-sm ${changed ? "bg-warning-bg font-medium text-warning" : "bg-canvas text-ink-muted"}`} role={changed ? "status" : undefined}>
          {changed
            ? `แก้ข้อกำหนดแล้ว เมื่อบันทึกจะเป็นฉบับที่ ${version + 1} คนที่กำลังกรอกใบสมัครอยู่ต้องกดรับทราบใหม่`
            : `ข้อกำหนดฉบับที่ ${version} · ถ้าแก้ไข จะขึ้นเป็นฉบับใหม่ และคนที่กำลังกรอกอยู่ต้องกดรับทราบใหม่`}
        </p>
      ) : null}
    </div>
  );
}
