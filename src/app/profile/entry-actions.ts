"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { ENTRY_COOKIE } from "@/lib/members/entry-cookie";

/** From an entry's page to the membership form, by way of creating (or opening) the login. */
export async function joinFromEntry(formData: FormData) {
  (await cookies()).set(ENTRY_COOKIE, String(formData.get("token") ?? ""), {
    httpOnly: true,
    maxAge: 60 * 60,
    sameSite: "lax",
    secure: (await headers()).get("x-forwarded-proto") === "https",
  });
  redirect("/login?mode=signup&next=/profile");
}

/** The form was filled in with somebody else's entry, on a shared phone or computer. */
export async function dropCarriedEntry() {
  (await cookies()).delete(ENTRY_COOKIE);
  redirect("/profile");
}
