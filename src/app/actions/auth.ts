"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { isAuthRateLimited, signInErrorStatus, signUpStatus } from "@/lib/auth/auth-status";
import { CHANGE_PASSWORD_PATH, mustChangePassword } from "@/lib/auth/must-change";
import { resolvePostLoginPath } from "@/lib/auth/post-login";
import { publicOrigin } from "@/lib/auth/recovery";
import { hasSupabasePublicConfig, isGoogleAuthEnabled } from "@/lib/supabase/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalizeEmail } from "@/lib/validation";

function getSafeRedirectPath(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return "/auth/complete";
  }

  return value;
}

function getAppOrigin() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://127.0.0.1:3555").replace(/\/$/, "");
}

/**
 * Where the confirmation e-mail sends the new member. `flow=signup` lets /auth/confirm tell a
 * confirmed address apart from a failed link when the session cannot be opened in that browser.
 * The origin must be listed under Supabase Auth → URL Configuration → Redirect URLs.
 */
async function signupConfirmRedirect() {
  const headerList = await headers();
  const origin = publicOrigin(headerList.get("x-forwarded-host") ?? headerList.get("host"), headerList.get("x-forwarded-proto"));
  return `${origin}/auth/confirm?flow=signup&next=${encodeURIComponent("/profile")}`;
}

export async function signUpWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!email.includes("@")) {
    redirect("/login?mode=signup&error=invalid-email");
  }

  if (password.length < 8) {
    redirect("/login?mode=signup&error=weak-password");
  }

  if (password !== confirmPassword) {
    redirect("/login?mode=signup&error=password-mismatch");
  }

  if (!hasSupabasePublicConfig()) {
    redirect("/login?mode=signup&error=missing-config");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: await signupConfirmRedirect(),
    },
  });

  if (error) {
    console.error("[auth] sign-up failed:", error.status, error.code, error.message);
  }

  const status = signUpStatus(data, error);

  if (status === "signed-in") {
    redirect("/profile?status=account-created");
  }

  if (status === "confirm-email") {
    // The project requires a confirmed address: signing in before opening the e-mail link fails.
    redirect("/login?mode=signin&confirm=sent");
  }

  redirect(`/login?mode=signup&error=${status}`);
}

/** Sends the sign-up confirmation link again. The answer is the same whether or not the address has an account. */
export async function resendSignupConfirmation(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? ""));

  if (!email.ok || !email.value) {
    redirect("/login?error=invalid-email&resend=1");
  }

  if (!hasSupabasePublicConfig()) {
    redirect("/login?error=missing-config");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: email.value,
    options: { emailRedirectTo: await signupConfirmRedirect() },
  });

  if (error) {
    console.error("[auth] confirmation resend failed:", error.status, error.code, error.message);
    if (isAuthRateLimited(error)) {
      redirect("/login?error=rate-limited&resend=1");
    }
  }

  redirect("/login?confirm=resent");
}

export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = getSafeRedirectPath(formData.get("next"));

  if (!email.includes("@") || password.length < 8) {
    redirect(`/login?error=invalid-credentials&next=${encodeURIComponent(next)}`);
  }

  if (!hasSupabasePublicConfig()) {
    redirect(`/login?error=missing-config&next=${encodeURIComponent(next)}`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    console.error("[auth] sign-in failed:", error?.status, error?.code, error?.message);
    // An unconfirmed address is not a wrong password: say so and offer a new confirmation link.
    redirect(`/login?error=${signInErrorStatus(error)}&next=${encodeURIComponent(next)}`);
  }

  if (mustChangePassword(data.user.app_metadata)) {
    redirect(`${CHANGE_PASSWORD_PATH}?status=must-change`);
  }

  // Resolve the landing page here instead of bouncing through /auth/complete:
  // Next follows action redirects server-side and a second hop would not carry
  // the session cookies that were just set. The lookup reads this user's own rows by id with the
  // server client: through the just-created session it sometimes ran before the new session
  // applied, saw no roles under RLS, and sent an admin to the member application form (E2E run).
  if (next === "/auth/complete") {
    redirect(await resolvePostLoginPath(createAdminClient(), data.user.id));
  }

  redirect(next);
}

export async function signInWithGoogle(formData: FormData) {
  const next = getSafeRedirectPath(formData.get("next"));

  if (!hasSupabasePublicConfig() || !isGoogleAuthEnabled()) {
    redirect(`/login?error=missing-config&next=${encodeURIComponent(next)}`);
  }

  const origin = getAppOrigin();
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      queryParams: {
        access_type: "offline",
        prompt: "consent",
      },
      redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });

  if (error || !data.url) {
    redirect(`/login?error=google-failed&next=${encodeURIComponent(next)}`);
  }

  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();

  await supabase.auth.signOut();
  redirect("/login?signedOut=1");
}
