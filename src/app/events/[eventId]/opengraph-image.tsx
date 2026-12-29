import { shareImage, shareImageSize } from "@/components/entry/share-image";
import { formatFee, formatThaiDateLong, formatThaiTime } from "@/lib/display";
import { loadPublicEvent, venueText } from "@/lib/events/public";

// Preview image for a shared event link (chat apps show it with the title and description).

export const alt = "กิจกรรมออกรอบ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค";
export const size = shareImageSize;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await loadPublicEvent(eventId).catch(() => null);
  if (!event) return shareImage({ lines: ["สมัครกิจกรรมออกรอบ จองรอบเรียน และดูผลการแข่งขัน"] });
  return shareImage({
    lines: [
      formatThaiDateLong(event.eventDate),
      [event.teeOffTime ? `ออกรอบ ${formatThaiTime(event.teeOffTime)}` : null, venueText(event)].filter(Boolean).join(" · "),
      `ค่าสมัคร ${formatFee(event.memberPrice)}`,
    ],
    title: event.name,
  });
}
