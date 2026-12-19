/**
 * Name fields of the membership application. First and last name are separate required inputs;
 * `fullName` is their joined form, which every page shows and the directory match compares.
 */

type FormLike = { get(name: string): FormDataEntryValue | null; has(name: string): boolean };

const clean = (value: FormDataEntryValue | null) => String(value ?? "").trim().replace(/\s+/g, " ");

/**
 * Reads the applicant's name from the form. A form rendered before the split still posts a single
 * `fullName`; it is accepted as-is (first/last stay null).
 */
export function readApplicantName(formData: FormLike) {
  const split = formData.has("firstName") || formData.has("lastName");
  if (!split) {
    const fullName = clean(formData.get("fullName"));
    return { complete: Boolean(fullName), firstName: null, fullName, lastName: null };
  }
  const firstName = clean(formData.get("firstName"));
  const lastName = clean(formData.get("lastName"));
  return {
    complete: Boolean(firstName && lastName),
    firstName,
    fullName: [firstName, lastName].filter(Boolean).join(" "),
    lastName,
  };
}

/** "สมชาย ใจดี" → first "สมชาย", last "ใจดี"; prefills the split fields for rows saved before the split. */
export function splitFullName(value: string | null | undefined) {
  const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}
