"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { MUST_CHANGE_PASSWORD_KEY, mustChangePassword } from "@/lib/auth/must-change";
import { getSessionUser } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { RECOVERY_COOKIE, RESET_PASSWORD_PATH, publicOrigin } from "@/lib/auth/recovery";
import { hasSupabasePublicConfig } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { normalizeEmail, normalizePhone } from "@/lib/validation";

const MIN_PASSWORD = 8;

/** Sends a reset link. The answer is the same whether or not the address has an account. */
export async function requestPasswordReset(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? ""));

  if (!email.ok || !email.value) {
    redirect("/forgot-password?status=email-invalid");
  }
  if (!hasSupabasePublicConfig()) {
    redirect("/forgot-password?status=missing-config");
  }

  const headerList = await headers();
  const origin = publicOrigin(headerList.get("x-forwarded-host") ?? headerList.get("host"), headerList.get("x-forwarded-proto"));
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.value, {
    redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(RESET_PASSWORD_PATH)}`,
  });

  if (error) {
    console.error("[auth] reset request failed:", error.status, error.code, error.message);
    if (error.status === 429 || error.code === "over_email_send_rate_limit") {
      redirect("/forgot-password?status=rate-limited");
    }
  }

  redirect("/forgot-password?status=sent");
}

/** Requests one contact, and the whole club, may leave per hour (the rest are dropped quietly). */
const REQUESTS_PER_CONTACT = 3;
const REQUESTS_PER_CLUB = 30;

/**
 * "ลืมรหัสผ่าน" without e-mail: records a request for the club's staff, who set a temporary
 * password from the members page (migration 20261220090000). The answer is the same whether or
 * not the e-mail or phone belongs to a member, so the form cannot be used to find accounts.
 */
export async function requestStaffPasswordReset(formData: FormData) {
  const raw = String(formData.get("contact") ?? "").trim().slice(0, 120);
  const fullName = String(formData.get("fullName") ?? "").trim().slice(0, 120) || null;
  const email = raw.includes("@") ? normalizeEmail(raw) : null;
  const phone = email ? null : normalizePhone(raw);
  const contact = email?.ok ? email.value : phone?.ok ? phone.value : null;
  if (!contact) {
    redirect("/forgot-password?status=contact-invalid");
  }
  if (!hasSupabasePublicConfig()) {
    redirect("/forgot-password?status=missing-config");
  }

  try {
    const admin = createAdminClient();
    const { data: club } = await admin
      .from("clubs")
      .select("id")
      .eq("status", "active")
      .is("archived_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (club) {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const [byContact, byClub] = await Promise.all([
        admin.from("password_reset_requests").select("id", { count: "exact", head: true }).eq("club_id", club.id).eq("contact", contact).gte("created_at", since),
        admin.from("password_reset_requests").select("id", { count: "exact", head: true }).eq("club_id", club.id).gte("created_at", since),
      ]);
      if ((byContact.count ?? 0) < REQUESTS_PER_CONTACT && (byClub.count ?? 0) < REQUESTS_PER_CLUB) {
        const { data: member } = await admin
          .from("members")
          .select("id")
          .eq("club_id", club.id)
          .eq(email ? "email" : "phone", contact)
          .is("archived_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const { error } = await admin.from("password_reset_requests").insert({ club_id: club.id, contact, full_name: fullName, member_id: member?.id ?? null });
        if (error) console.error("[auth] staff reset request failed:", error.code, error.message);
      }
    }
  } catch (error) {
    console.error("[auth] staff reset request failed:", error instanceof Error ? error.message : error);
  }

  redirect("/forgot-password?status=request-sent");
}

function back(status: string): never {
  redirect(`${RESET_PASSWORD_PATH}?status=${status}`);
}

/**
 * Changes the signed-in user's password. Without a just-verified reset link the current password
 * is checked first; other sessions are signed out afterwards.
 */
export async function changePassword(formData: FormData) {
  const user = await getSessionUser();

  if (!user?.email) {
    redirect(`/login?next=${encodeURIComponent(RESET_PASSWORD_PATH)}`);
  }

  const cookieStore = await cookies();
  const viaResetLink = cookieStore.get(RECOVERY_COOKIE)?.value === user.id;
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (password.length < MIN_PASSWORD) back("weak-password");
  if (password !== confirmPassword) back("password-mismatch");

  const supabase = await createClient();

  if (!viaResetLink) {
    if (!currentPassword) back("current-password-required");
    if (currentPassword === password) back("same-password");
    const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (error) back("current-password-wrong");
  }

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    console.error("[auth] password change failed:", error.status, error.code, error.message);
    if (error.code === "same_password") back("same-password");
    if (error.code === "weak_password") back("weak-password");
    if (error.code === "reauthentication_needed") back("reauth-needed");
    back("password-change-failed");
  }

  if (mustChangePassword(user.appMetadata)) {
    const { error: clearError } = await createAdminClient().auth.admin.updateUserById(user.id, {
      app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: false },
    });
    if (clearError) console.error("[auth] clearing must_change_password failed:", clearError.message);
    // The flag is read from the session JWT; refresh it so the proxy stops redirecting.
    await supabase.auth.refreshSession();
  }

  cookieStore.delete(RECOVERY_COOKIE);
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
  if (signOutError) {
    console.error("[auth] sign out other sessions failed:", signOutError.message);
  }

  back("password-changed");
}
