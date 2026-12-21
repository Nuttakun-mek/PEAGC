/**
 * Projects may require a nickname, so people without one type "-", "." or "ไม่มี". Those are kept as
 * typed in the data and never shown as a name.
 */
const NONE = new Set(["ไม่มี", "none", "n/a", "na"]);

export function realNickname(value: string | null | undefined) {
  const text = value?.trim() ?? "";
  return /[\p{L}\p{N}]/u.test(text) && !NONE.has(text.toLowerCase()) ? text : null;
}

/** "สมชาย ใจดี (-)", as the database puts the name together → "สมชาย ใจดี". */
export function withoutEmptyNickname(label: string) {
  const match = /^(.*\S)\s*\(([^()]*)\)$/.exec(label.trim());
  return match && !realNickname(match[2]) ? match[1] : label;
}
