// Reading and checking the entry form. The database checks the same things again
// (_event_entry_values); this version gives every field its own message before anything is sent.

export type EntryField =
  | "association_code"
  | "department"
  | "division"
  | "employee_code"
  | "first_name"
  | "handicap"
  | "last_name"
  | "phone"
  | "terms"
  | "title_prefix";

/** p_entry of submit_event_entry / resubmit_event_entry / update_event_entry. */
export type EntryValues = {
  association_code: string;
  department: string;
  division: string;
  employee_code: string;
  first_name: string;
  handicap: string;
  last_name: string;
  phone: string;
  title_prefix: string;
};

export const emptyEntryValues: EntryValues = {
  association_code: "",
  department: "",
  division: "",
  employee_code: "",
  first_name: "",
  handicap: "",
  last_name: "",
  phone: "",
  title_prefix: "",
};

export type EntryFieldErrors = Partial<Record<EntryField, string>>;

export const entryFieldLabels: Record<EntryField, string> = {
  association_code: "เลขสมาชิกสมาคมสโมสร",
  department: "สังกัด",
  division: "ประเภทที่สมัคร",
  employee_code: "รหัสพนักงาน",
  first_name: "ชื่อ",
  handicap: "แต้มต่อ",
  last_name: "นามสกุล",
  phone: "เบอร์โทร",
  terms: "ข้อกำหนด",
  title_prefix: "คำนำหน้า",
};

export const entryFieldErrors: Record<EntryField, string> = {
  association_code: "กรอกเลขสมาชิกสมาคมสโมสร",
  department: "ชื่อสังกัดยาวเกินไป",
  division: "เลือกประเภทที่สมัคร",
  employee_code: "กรอกรหัสพนักงาน 3-20 ตัว เป็นตัวเลขหรือตัวอักษรอังกฤษ",
  first_name: "กรอกชื่อ",
  handicap: "แต้มต่อต้องเป็นตัวเลข 0-54 หรือเว้นว่างถ้าไม่มี",
  last_name: "กรอกนามสกุล",
  phone: "กรอกเบอร์โทรให้ครบ เช่น 0812345678",
  terms: "อ่านและยอมรับข้อกำหนดก่อนส่งใบสมัคร",
  title_prefix: "คำนำหน้ายาวเกินไป",
};

const thaiDigits = "๐๑๒๓๔๕๖๗๘๙";
const plain = (value: unknown) =>
  String(value ?? "")
    .replace(/[๐-๙]/g, (digit) => String(thaiDigits.indexOf(digit)))
    .replace(/\s+/g, " ")
    .trim();

/** "๐๘๑-234 5678" or "+66 81 234 5678" -> "0812345678". */
export function tidyEntryPhone(value: unknown) {
  return plain(value).replace(/[^0-9+]/g, "").replace(/^\+?66(?=[0-9]{8,9}$)/, "0");
}

/** " ab-c 234 " -> "ABC234": what people type from a note or a screenshot. */
export function tidyEntryRef(value: unknown) {
  return plain(value).toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** DOM id of the block around a field; its first control is the one to focus. The slip fields use the same ids (entrySlipFieldId). */
export function entryFieldId(field: string) {
  return `entry-field-${field}`;
}

/** The nine text fields of the form, tidied (Thai digits to 0-9, spaces, phone and code separators). */
export function readEntryValues(formData: Pick<FormData, "get">): EntryValues {
  const text = (key: keyof EntryValues) => plain(formData.get(key));
  return {
    association_code: text("association_code"),
    department: text("department"),
    division: text("division"),
    employee_code: text("employee_code").replace(/\s/g, "").toUpperCase(),
    first_name: text("first_name"),
    handicap: text("handicap").replace(/^\+/, "-").replace(/,/g, "."),
    last_name: text("last_name"),
    phone: tidyEntryPhone(formData.get("phone")),
    title_prefix: text("title_prefix"),
  };
}

/** One message per wrong field, in the order the fields stand on the page; empty object = ready to send. */
export function checkEntryValues(
  values: EntryValues,
  event: { divisions: string[]; requireAssociation: boolean },
  { termsAccepted = true }: { termsAccepted?: boolean } = {},
): EntryFieldErrors {
  const errors: EntryFieldErrors = {};
  const bad = (field: EntryField) => {
    errors[field] = entryFieldErrors[field];
  };
  if (!/^[A-Z0-9-]{3,20}$/.test(values.employee_code)) bad("employee_code");
  if (values.title_prefix.length > 30) bad("title_prefix");
  if (!values.first_name || values.first_name.length > 80) bad("first_name");
  if (!values.last_name || values.last_name.length > 80) bad("last_name");
  if (!/^0[0-9]{8,9}$/.test(values.phone)) bad("phone");
  if (values.association_code.length > 30 || (event.requireAssociation && !values.association_code)) bad("association_code");
  if (values.department.length > 160) bad("department");
  if (event.divisions.length && !event.divisions.includes(values.division)) bad("division");
  if (values.handicap) {
    const handicap = Number(values.handicap);
    if (!/^-?[0-9]{1,2}(\.[0-9])?$/.test(values.handicap) || handicap < -10 || handicap > 54) bad("handicap");
  }
  if (!termsAccepted) bad("terms");
  return errors;
}

/** The field a database INVALID error names in its detail, for a message next to that field. */
export function fieldFromDbDetail(detail: string | null | undefined): EntryField | null {
  return detail && detail in entryFieldErrors ? (detail as EntryField) : null;
}
