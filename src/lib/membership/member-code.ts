/**
 * Member numbers: "PEAGC-" + the number, zero-padded to 4 digits (PEAGC-0100). Numbers from
 * 10000 up are written in full (PEAGC-10000), never truncated. The same rule is enforced in the
 * database (public.format_member_code and the members/member_code_reservations check constraints),
 * so one number has exactly one spelling and the unique constraint really means "unique number".
 */

export const MEMBER_CODE_PREFIX = "PEAGC-";

/** Auto numbering starts here; lower numbers stay free for staff to hand out or reserve. */
export const MEMBER_CODE_AUTO_START = 100;

/** Pattern for the number inputs: "100", "0100", "PEAGC-100" or "PEAGC-0100" (any case). */
export const MEMBER_CODE_INPUT_PATTERN = "(?:[Pp][Ee][Aa][Gg][Cc]-?)?[0-9]{1,6}";

export function formatMemberCode(value: number) {
  return `${MEMBER_CODE_PREFIX}${value < 10000 ? String(value).padStart(4, "0") : String(value)}`;
}

/**
 * Staff input → canonical code. Accepts the bare number or the full code, any case, with or
 * without the dash; "" means "not given". Number 0 and anything else are invalid.
 */
export function parseMemberCode(input: string | null | undefined): { code: string | null; ok: boolean } {
  const value = (input ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!value) return { code: null, ok: true };
  const match = /^(?:PEAGC-?)?(\d{1,6})$/.exec(value);
  if (!match) return { code: null, ok: false };
  const number = Number(match[1]);
  if (!Number.isInteger(number) || number < 1) return { code: null, ok: false };
  return { code: formatMemberCode(number), ok: true };
}
