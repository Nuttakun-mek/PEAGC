"use server";

import { cookies } from "next/headers";

import { ENTRY_COOKIE } from "@/lib/members/entry-cookie";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { readApplicantName } from "@/lib/membership/applicant-name";
import { type MemberType, generalType } from "@/lib/membership/member-type";
import { type DirectoryProfileRow, directoryProfileColumns, employeeMatchDetail, matchDirectory } from "@/lib/membership/matching";
import { PRIVACY_POLICY_VERSION, loadMembershipSettings } from "@/lib/membership/settings";
import { anyCorruptedText } from "@/lib/text-integrity";
import { isValidHandicap, normalizeEmployeeCode, normalizePhone } from "@/lib/validation";

import { createAdminClient } from "@/lib/supabase/admin";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

function getString(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

function getNumberOrNull(formData: FormData, key: string) {
  const value = getString(formData, key);

  if (!value) {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function getAvatarFile(formData: FormData) {
  const file = formData.get("avatar");

  if (!(file instanceof File) || file.size === 0) {
    return null;
  }

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return { error: "invalid-avatar-type" as const, file: null };
  }

  if (file.size > 5 * 1024 * 1024) {
    return { error: "avatar-too-large" as const, file: null };
  }

  return { error: null, file };
}

/** Statuses a member cannot leave by editing their own profile (admin or the daily job decides). */
const STICKY_STATUSES = ["inactive", "expired", "suspended", "resigned"];

/** Columns added by the membership_points migration; dropped from the write when it is not applied yet. */
const MEMBERSHIP_COLUMNS = [
  "applicant_type",
  "sponsor_member_id",
  "pdpa_consent_at",
  "pdpa_policy_version",
  "photo_consent",
  "photo_consent_at",
] as const;

export async function savePersonalProfile(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/profile");
  }

  const applicantName = readApplicantName(formData);
  const fullName = applicantName.fullName;
  const nickname = getString(formData, "nickname");
  const phoneInput = normalizePhone(getString(formData, "phone"));
  const lineId = getString(formData, "lineId");
  // PEA staff sign up with an employee code; outsiders name an active member who vouches for them.
  // An instructor needs neither (staff check them); one who is PEA staff may give the code.
  const alreadyTeaches = !formData.has("memberKind") && !formData.has("applicantType");
  const asInstructor = alreadyTeaches || getString(formData, "memberKind") === "instructor";
  const typedCode = normalizeEmployeeCode(getString(formData, "employeeCode"));
  const applicantType = (asInstructor ? !typedCode : getString(formData, "applicantType") === "external") ? "external" : "staff";
  const employeeCode = applicantType === "staff" ? typedCode : "";
  const sponsorCode = getString(formData, "sponsorCode").replace(/\s+/g, "").toUpperCase();
  const organization = getString(formData, "organization");
  const handicap = getNumberOrNull(formData, "handicap");
  const skillLevel = getString(formData, "skillLevel");
  const avatarInput = getAvatarFile(formData);
  const consentGiven = getString(formData, "pdpaConsent") === "yes";
  // The consent block renders this marker, so an unticked photo box means "no" (not "not shown").
  const photoConsentShown = formData.has("photoConsentShown");
  const photoConsent = getString(formData, "photoConsent") === "yes";

  if (
    !applicantName.complete ||
    !nickname ||
    !getString(formData, "phone") ||
    !lineId ||
    (applicantType === "staff" && !employeeCode)
  ) {
    redirect("/profile?status=missing-required");
  }
  if (applicantType === "external" && !asInstructor && !sponsorCode) {
    redirect("/profile?status=sponsor-required");
  }
  if (!phoneInput.ok || !phoneInput.value) {
    redirect("/profile?status=phone-invalid");
  }
  const phone = phoneInput.value;
  if (!isValidHandicap(handicap) || (getString(formData, "handicap") && handicap === null)) {
    redirect("/profile?status=handicap-invalid");
  }
  if (anyCorruptedText([fullName, nickname, lineId, organization, ...["titlePrefix", "associationCode", "department"].map((name) => getString(formData, name))])) {
    redirect("/profile?status=text-corrupted");
  }

  if (avatarInput?.error) {
    redirect(`/profile?status=${avatarInput.error}`);
  }

  const { data: club, error: clubError } = await supabase
    .from("clubs")
    .select("id")
    .eq("status", "active")
    .is("archived_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (clubError || !club) {
    redirect("/profile?status=no-club");
  }

  const admin = createAdminClient();

  // Staff's last word on the application. Turned down: it stays closed until staff reopen it (the
  // row is archived, and saving here would bring it back). Sent back: this save is the new version.
  // Read apart from the rest so a database without these columns still saves the form.
  const { data: reviewState } = await admin
    .from("members")
    .select("archived_at, status_reason, review_returned_at")
    .eq("club_id", club.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (reviewState?.archived_at && reviewState.status_reason === "application_rejected") {
    redirect("/profile?status=application-rejected");
  }

  // One employee code belongs to one member: refuse a code another account already uses.
  if (employeeCode) {
    const { data: codeOwner } = await admin
      .from("members")
      .select("id")
      .eq("club_id", club.id)
      .ilike("employee_code", employeeCode.replace(/[\\%_]/g, (char) => `\\${char}`))
      .is("archived_at", null)
      .neq("user_id", user.id)
      .limit(1)
      .maybeSingle();

    if (codeOwner) {
      redirect("/profile?status=employee-code-taken");
    }
  }

  // The member row as it is now. Newer columns may be missing until the migration is applied.
  type ExistingMember = {
    employee_code: string | null;
    joined_at: string | null;
    member_code: string | null;
    member_type_id: string | null;
    pdpa_consent_at?: string | null;
    photo_consent?: boolean | null;
    status: string;
  };
  const legacyColumns = "employee_code, member_code, member_type_id, status, joined_at";
  let membershipSchema = true;
  let existingResult = await admin
    .from("members")
    .select(`${legacyColumns}, pdpa_consent_at, photo_consent`)
    .eq("club_id", club.id)
    .eq("user_id", user.id)
    .is("archived_at", null)
    .maybeSingle();
  if (existingResult.error && classifyDbError(existingResult.error) === "schema-outdated") {
    membershipSchema = false;
    existingResult = await admin
      .from("members")
      .select(legacyColumns)
      .eq("club_id", club.id)
      .eq("user_id", user.id)
      .is("archived_at", null)
      .maybeSingle();
  }
  const existingMember = (existingResult.data ?? null) as ExistingMember | null;

  // PDPA: consent is required once (sign-up, or the first save after this was introduced).
  if (membershipSchema && !existingMember?.pdpa_consent_at && !consentGiven) {
    redirect("/profile?status=consent-required");
  }

  const { settings } = await loadMembershipSettings(admin, club.id);

  let sponsor: { id: string; member_code: string | null } | null = null;
  if (applicantType === "external" && !asInstructor) {
    const { data: sponsorRow } = await admin
      .from("members")
      .select("id, member_code")
      .eq("club_id", club.id)
      .ilike("member_code", sponsorCode.replace(/[\\%_]/g, (char) => `\\${char}`))
      .eq("status", "active")
      .is("archived_at", null)
      .neq("user_id", user.id)
      .limit(1)
      .maybeSingle();
    if (!sponsorRow) {
      redirect("/profile?status=sponsor-not-found");
    }
    sponsor = sponsorRow;
  }

  const { data: directoryData } = employeeCode
    ? await admin
        .from("employee_directory")
        .select(directoryProfileColumns)
        .eq("club_id", club.id)
        .eq("employee_code", employeeCode)
        .order("archived_at", { ascending: false, nullsFirst: true })
        .limit(1)
        .maybeSingle()
    : { data: null };
  const directory = (directoryData ?? null) as DirectoryProfileRow | null;
  const match = matchDirectory({ directory, email: user.email ?? null, fullName });
  const verifiedDirectory = match.canAutoApprove && directory ? directory : null;
  const liveDirectory = directory && !directory.archived_at ? directory : null;

  // New sign-ups are general members until staff approve them; "ผู้สอน" is a request (below).
  let memberTypeId = existingMember?.member_type_id ?? null;
  if (!memberTypeId) {
    const { data: types } = await admin
      .from("member_types")
      .select("id, name, is_instructor")
      .eq("club_id", club.id)
      .eq("status", "active")
      .order("created_at", { ascending: true });
    memberTypeId = generalType((types ?? []) as MemberType[])?.id ?? null;
  }

  // Status: admin decisions stick; an approved member keeps access while the identity is the same;
  // everyone else waits until staff have checked their data (the sign-up page promises this).
  const previousStatus = existingMember?.status ?? null;
  const sameIdentity =
    applicantType === "staff"
      ? Boolean(existingMember?.employee_code) && normalizeEmployeeCode(existingMember?.employee_code) === employeeCode
      : !existingMember?.employee_code;
  // The form shows these only when they have something in them. Not shown: what the club has stays,
  // unless the code now names somebody else.
  const optional = (name: string) => (formData.has(name) ? getString(formData, name) || null : sameIdentity ? undefined : null);
  let nextStatus: string;
  if (previousStatus && STICKY_STATUSES.includes(previousStatus)) {
    nextStatus = previousStatus;
  } else if (previousStatus === "active" && sameIdentity) {
    nextStatus = "active";
  } else {
    nextStatus = "pending_verification";
  }
  const nowIso = new Date().toISOString();
  const memberCode = existingMember?.member_code ?? null;
  let avatarUrl: string | null = null;

  if (avatarInput?.file) {
    const extension = avatarInput.file.type.split("/")[1] ?? "jpg";
    const objectPath = `${club.id}/${user.id}/${Date.now()}.${extension}`;
    const { error: uploadError } = await admin.storage
      .from("member-avatars")
      .upload(objectPath, avatarInput.file, {
        contentType: avatarInput.file.type,
        upsert: true,
      });

    if (uploadError) {
      redirect("/profile?status=avatar-upload-failed");
    }

    const { data: publicUrl } = admin.storage
      .from("member-avatars")
      .getPublicUrl(objectPath);

    avatarUrl = publicUrl.publicUrl;
  }

  const memberPayload: Record<string, unknown> = {
      avatar_url: avatarUrl || undefined,
      association_member_code: verifiedDirectory?.association_member_code ?? optional("associationCode"),
      association_member_type: liveDirectory?.member_type ?? null,
      association_membership_status: liveDirectory?.membership_status ?? null,
      bureau: verifiedDirectory?.bureau ?? null,
      club_id: club.id,
      email: user.email,
      affiliation: verifiedDirectory?.affiliation ?? optional("affiliation"),
      department: verifiedDirectory?.department ?? optional("department"),
      division: verifiedDirectory?.division ?? null,
      employee_code: employeeCode || null,
      employee_directory_id: applicantType === "staff" ? (liveDirectory?.id ?? null) : null,
      employee_match_checked_at: nowIso,
      employee_match_detail:
        applicantType === "staff"
          ? employeeMatchDetail(directory, match)
          : !asInstructor
            ? { reason: "external", sponsor_code: sponsorCode, sponsor_member_id: sponsor?.id ?? null }
            : previousStatus === "active"
              ? undefined
              : {},
      employee_match_status: applicantType === "external" ? "not_checked" : match.status,
      // The directory's spelling wins once matched; until then keep what the applicant typed.
      first_name: verifiedDirectory?.first_name ?? applicantName.firstName,
      full_name: verifiedDirectory?.full_name ?? fullName,
      handicap,
      last_name: verifiedDirectory?.last_name ?? applicantName.lastName,
      line_id: lineId || null,
      member_code: memberCode,
      member_type_id: memberTypeId ?? undefined,
      nickname: nickname || null,
      organization: organization || null,
      phone,
      position: verifiedDirectory?.position ?? null,
      section: verifiedDirectory?.section ?? null,
      skill_level: skillLevel || null,
      status: nextStatus,
      title_prefix: verifiedDirectory?.title_prefix ?? optional("titlePrefix"),
      updated_by: user.id,
      user_id: user.id,
      work_line: verifiedDirectory?.work_line ?? null,
      // membership_points columns
      applicant_type: applicantType,
      // A member who asks to teach keeps the sponsor they had.
      sponsor_member_id: asInstructor ? undefined : (sponsor?.id ?? null),
    };
  if (nextStatus === "pending_verification") {
    memberPayload.verification_note = null;
    memberPayload.verified_at = null;
    if (reviewState?.review_returned_at) {
      memberPayload.review_returned_at = null;
      memberPayload.resubmitted_at = nowIso;
    }
  }
  if (consentGiven && !existingMember?.pdpa_consent_at) {
    memberPayload.pdpa_consent_at = nowIso;
    memberPayload.pdpa_policy_version = settings.privacyPolicyVersion || PRIVACY_POLICY_VERSION;
  }
  if (photoConsentShown && photoConsent !== Boolean(existingMember?.photo_consent)) {
    memberPayload.photo_consent = photoConsent;
    memberPayload.photo_consent_at = nowIso;
  }
  if (!membershipSchema) {
    for (const column of MEMBERSHIP_COLUMNS) delete memberPayload[column];
  }

  // One name everywhere: the profile shows the member's (directory-verified) full name.
  const { error: profileError } = await supabase.from("profiles").upsert({
    display_name: memberPayload.full_name as string,
    id: user.id,
    line_id: lineId || null,
    phone,
    updated_at: nowIso,
  });

  if (profileError) {
    redirect("/profile?status=profile-failed");
  }

  // Written with the service role after the checks above: the members RLS policy only lets a
  // member save "pending_verification", so an auto-approved sign-up could not set "active".
  let { error: memberError } = await admin.from("members").upsert(memberPayload, { onConflict: "club_id,user_id" });
  if (memberError && classifyDbError(memberError) === "schema-outdated" && membershipSchema) {
    for (const column of MEMBERSHIP_COLUMNS) delete memberPayload[column];
    ({ error: memberError } = await admin.from("members").upsert(memberPayload, { onConflict: "club_id,user_id" }));
  }

  if (memberError) {
    logDbError("profile.member_upsert", memberError);
    redirect(memberError.code === "23505" && memberError.message?.includes("employee_code") ? "/profile?status=employee-code-taken" : "/profile?status=member-failed");
  }

  if (avatarUrl) {
    await supabase
      .from("profiles")
      .update({ avatar_url: avatarUrl })
      .eq("id", user.id);
  }

  // "ผู้สอน" is only a request: staff confirm it on the approval card or, for an approved member,
  // in the queue on the members page. Changing one's mind before that takes it back.
  if (!alreadyTeaches) {
    const requests = admin
      .from("members")
      .update(asInstructor ? { coach_request_status: "requested", coach_requested_at: nowIso } : { coach_request_status: null, coach_requested_at: null })
      .eq("club_id", club.id)
      .eq("user_id", user.id);
    const { error: coachError } = await (asInstructor
      ? requests.or("coach_request_status.is.null,coach_request_status.eq.rejected")
      : requests.eq("coach_request_status", "requested"));
    if (coachError) logDbError("profile.coach_request", coachError);
  }

  // The competition entry they started from has done its work.
  (await cookies()).delete(ENTRY_COOKIE);
  redirect(nextStatus === "pending_verification" ? "/member?status=pending-review" : "/member?status=profile-saved");
}
