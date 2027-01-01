import { Stepper } from "@/components/ui/stepper";
import type { Hh69Step } from "@/lib/hh69/errors";

export const HH69_STEPS: { key: string; short: string; step: Hh69Step; title: string }[] = [
  { key: "applicant", short: "ผู้สมัคร", step: 1, title: "ข้อมูลผู้สมัคร" },
  { key: "terms", short: "ข้อกำหนด", step: 2, title: "ข้อกำหนด" },
  { key: "round", short: "เลือกกลุ่ม", step: 3, title: "เลือกกลุ่มเรียน" },
  { key: "confirm", short: "ยืนยัน", step: 4, title: "ยืนยันการสมัคร" },
  { key: "done", short: "เสร็จสิ้น", step: 5, title: "สมัครสำเร็จ" },
];

/** 1 ข้อมูลผู้สมัคร · 2 ข้อกำหนด · 3 เลือกกลุ่มเรียน · 4 ยืนยัน · 5 เสร็จสิ้น. Finished steps can be reopened (until step 5). */
export function Hh69Stepper({ current, onGo }: { current: Hh69Step; onGo: (step: Hh69Step) => void }) {
  return <Stepper current={current - 1} locked={current === 5} onGo={(index) => onGo(HH69_STEPS[index].step)} steps={HH69_STEPS} />;
}
