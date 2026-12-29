import { shareImage, shareImageSize } from "@/components/entry/share-image";
import { formatFee, formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { loadEntryEvent } from "@/lib/entries/load";

// Preview image for a shared sign-up link, drawn like the one of the event page.

export const alt = "สมัครแข่งขัน ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค";
export const size = shareImageSize;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const event = await loadEntryEvent((await params).slug).catch(() => null);
  if (!event) return shareImage({ lines: ["สมัครกิจกรรมของชมรมได้จากลิงก์ในประกาศ"] });
  return shareImage({
    lines: [
      formatThaiDateLong(event.eventDate),
      [event.teeOffTime ? `ออกรอบ ${formatThaiTime(event.teeOffTime)}` : null, event.place].filter(Boolean).join(" · "),
      `ค่าสมัคร ${formatFee(event.fee)}`,
    ],
    title: event.name,
  });
}
