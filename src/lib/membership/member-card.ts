// Digital member card (/member/card) and what its QR shows when scanned (/card/<token>);
// rules in public.member_card_check (migration 20261224120000).

import { type MemberLifecycle, memberLifecycleLabels } from "./lifecycle";

export const CARD_TOKEN = /^[0-9a-f]{64}$/;

/** public.member_card_check(): the fields marked staff are null for anyone else. */
export type MemberCardCheck = {
  avatar_url: string | null;
  checked_at: string;
  club_name: string;
  expires_at: string | null;
  member_code: string | null;
  short_name: string;
  staff: boolean;
  state: string;
  valid: boolean;
  /** staff only */
  full_name: string | null;
  member_id: string | null;
  status_reason: string | null;
  type_name: string | null;
};

const stateLifecycle: Record<string, MemberLifecycle> = {
  active: "active",
  archived: "archived",
  expired: "expired",
  guest: "guest",
  inactive: "inactive",
  pending_verification: "pending",
  resigned: "resigned",
  suspended: "suspended",
};

/** "ใช้งาน", "หมดอายุ", "ระงับ"… for a card's state. */
export function cardStateLabel(state: string) {
  const lifecycle = stateLifecycle[state];
  return lifecycle ? memberLifecycleLabels[lifecycle] : state;
}

/** The address the QR opens. */
export function memberCardUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, "")}/card/${token}`;
}
