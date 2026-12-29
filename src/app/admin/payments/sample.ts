import type { ItemPaymentRow, RegistrationRow } from "@/lib/payments/review-rows";
import { crc16 } from "@/lib/promptpay";

// Invented rows for the preview without a login (?bypass=admin).

const slipBody = "0041000600000101030040220016363SAMPLE000123455102TH9104";

const event = { event_date: "2027-01-16", member_price: 1500, name: "คัดตัวนักกีฬา", slip_with_entry: true, status: "open", venue: "สนามกอล์ฟตัวอย่าง" };

export const sampleRegistrations: RegistrationRow[] = [
  {
    created_at: "2026-12-28T03:20:00.000Z",
    division: "หญิง",
    event_entries: { phone: "0800000001", ref: "K7M2QP" },
    event_id: "sample-event-1",
    events: event,
    guest_name: "กานดา ตีตรง",
    id: "sample-registration-1",
    members: null,
    payment_records: [
      {
        amount: 1500,
        created_at: "2026-12-28T03:20:00.000Z",
        files: { mime_type: "image/jpeg", object_path: "event/2026/12/sample.jpg" },
        id: "sample-payment-1",
        note: null,
        payer_name: "กานดา ตีตรง",
        slip_file_id: "sample-file-1",
        slip_transaction_ref: "016363SAMPLE00012345",
        status: "review",
        transferred_at: "2026-12-28T03:15:00.000Z",
        verification: {
          qr: { bank_code: "004", bank_name: "ธนาคารกสิกรไทย", checked_at: "2026-12-28T03:20:00.000Z", payload: slipBody + crc16(slipBody), reference: "016363SAMPLE00012345", state: "read" },
        },
      },
    ],
    status: "pending_review",
  },
  {
    created_at: "2026-12-28T04:00:00.000Z",
    division: "ชาย",
    event_id: "sample-event-1",
    events: event,
    guest_name: null,
    id: "sample-registration-2",
    members: { email: "member@example.com", full_name: "สมชาย ใจดี", member_code: "PEA001", phone: "0800000002" },
    payment_records: [
      {
        amount: 1500,
        created_at: "2026-12-28T04:00:00.000Z",
        files: { mime_type: "image/jpeg", object_path: "event/2026/12/sample.jpg" },
        id: "sample-payment-2",
        note: null,
        payer_name: "สมชาย ใจดี",
        slip_file_id: "sample-file-2",
        status: "review",
        transferred_at: "2026-12-28T03:58:00.000Z",
        verification: { duplicates: [{ payment_id: "sample-payment-9", reason: "same-file", status: "rejected" }], qr: { checked_at: "2026-12-28T04:00:00.000Z", state: "not-found" } },
      },
    ],
    status: "payment_review",
  },
  {
    created_at: "2026-12-26T04:00:00.000Z",
    division: "ชาย",
    event_entries: { phone: "0800000003", ref: "T4XW9C" },
    event_id: "sample-event-1",
    events: event,
    guest_name: "ธนา พัตต์นิ่ง",
    id: "sample-registration-3",
    members: null,
    payment_records: [
      {
        amount: 1500,
        created_at: "2026-12-26T04:00:00.000Z",
        files: { mime_type: "image/jpeg", object_path: "event/2026/12/sample.jpg" },
        id: "sample-payment-3",
        note: null,
        payer_name: "ธนา พัตต์นิ่ง",
        receipt_no: "RC2569-000123",
        slip_file_id: "sample-file-3",
        status: "approved",
        transferred_at: "2026-12-26T03:50:00.000Z",
      },
    ],
    status: "cancelled",
  },
  {
    created_at: "2026-12-29T02:30:00.000Z",
    division: "หญิง",
    event_id: "sample-event-1",
    events: event,
    guest_name: null,
    id: "sample-registration-4",
    members: { email: "new.member@example.com", full_name: "วิภา รักกอล์ฟ", member_code: "PEA002", phone: "0800000004" },
    payment_records: null,
    status: "pending_payment",
  },
];

export const sampleItemPayments: ItemPaymentRow[] = [
  {
    amount: 3500,
    created_at: "2026-11-20T02:00:00.000Z",
    description: "แพ็กเกจเรียน 10 ครั้ง (โค้ชเอ)",
    files: { mime_type: "image/jpeg", object_path: "lesson_package/2026/11/sample.jpg" },
    id: "sample-payment-4",
    members: { email: null, full_name: "ประเสริฐ ตีไกล", member_code: "PEA014", phone: "0800000005" },
    note: null,
    purpose: "lesson_package",
    receipt_no: "RC2569-000124",
    slip_file_id: "sample-file-4",
    status: "approved",
    transferred_at: "2026-11-20T01:58:00.000Z",
    verification: { expected_amount: 3500 },
  },
  {
    amount: 1200,
    created_at: "2026-11-21T04:00:00.000Z",
    description: "ค่าบำรุงสมาชิก ปี 2570",
    files: { mime_type: "application/pdf", object_path: "membership_fee/2026/11/sample.pdf" },
    id: "sample-payment-5",
    members: { email: "nok@example.com", full_name: "นกน้อย บินสูง", member_code: "PEA027", phone: null },
    note: null,
    purpose: "membership_fee",
    slip_file_id: "sample-file-5",
    status: "review",
    transferred_at: "2026-11-21T03:50:00.000Z",
    verification: { expected_amount: 1200, qr: { checked_at: "2026-11-21T04:00:00.000Z", state: "pdf" } },
  },
];
