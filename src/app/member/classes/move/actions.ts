"use server";

import { isHh69Id } from "@/lib/hh69/admin";
import { CANCEL_NOW_LATE, FROM_CREDIT, moveHref } from "@/lib/hh69/class-board";
import { selfServiceDone } from "@/lib/hh69/self-service";
import { redirectAfterAction as redirect } from "@/lib/navigation";
import { classifyDbError, logDbError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";

// Every function checks by itself that the application belongs to the caller and what the project allows.

const field = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

async function ask(name: "my_cancel_class" | "my_leave_wait" | "my_move_group" | "my_place_alerts" | "my_take_class", args: Record<string, boolean | string | null>): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(moveHref())}`);
  const { data, error } = await supabase.rpc(name, args);
  if (!error) return String(data);
  if (classifyDbError(error) === "schema-outdated") return "disabled";
  logDbError(`member.${name}`, error);
  return "failed";
}

/** The booking only decides which project the page scrolls back to. */
const bookingOf = (formData: FormData) => {
  const booking = field(formData, "booking");
  return isHh69Id(booking) ? booking : undefined;
};

/** `seat` = "<seat id>" or "<seat id>|<until when it gives the class back>", as the confirm window promised. */
export async function cancelMyClass(formData: FormData) {
  const booking = bookingOf(formData);
  const [seat, freeUntil] = field(formData, "seat").split("|");
  if (!isHh69Id(seat)) redirect(moveHref({ booking, status: "not-found" }));
  if (freeUntil && Date.parse(freeUntil) < Date.now()) redirect(moveHref({ booking, status: CANCEL_NOW_LATE }));
  // only_free: the database asks again too, should the time pass between the two.
  redirect(moveHref({ booking, status: await ask("my_cancel_class", { only_free: Boolean(freeUntil), target_seat: seat }) }));
}

/** `target` = "take:<id>" or "queue:<id>". */
function target(formData: FormData) {
  const [kind, id] = field(formData, "target").split(":");
  return isHh69Id(id) ? { id, queue: kind === "queue" } : null;
}

export async function takeMyClass(formData: FormData) {
  const booking = bookingOf(formData);
  const from = field(formData, "from");
  const goal = target(formData);
  if (!booking || !goal || !(from === FROM_CREDIT || isHh69Id(from))) redirect(moveHref({ booking, status: "not-found" }));
  const answer = await ask("my_take_class", { give_up: from === FROM_CREDIT ? null : from, queue: goal.queue, target_booking: booking, target_session: goal.id });
  // Not done: stay on the list to choose another one.
  redirect(moveHref({ booking, from: selfServiceDone(answer) ? undefined : from, status: answer }));
}

export async function moveMyGroup(formData: FormData) {
  const booking = bookingOf(formData);
  const goal = target(formData);
  if (!booking || !goal) redirect(moveHref({ booking, status: "not-found" }));
  const answer = await ask("my_move_group", { queue: goal.queue, target_booking: booking, target_round: goal.id });
  redirect(moveHref({ booking, status: answer === "moved" ? "group-moved" : answer }));
}

export async function leaveMyWait(formData: FormData) {
  const booking = bookingOf(formData);
  const wait = field(formData, "wait");
  if (!isHh69Id(wait)) redirect(moveHref({ booking, status: "not-found" }));
  redirect(moveHref({ booking, status: await ask("my_leave_wait", { target_wait: wait }) }));
}

/** `wanted` = "on" | "off": notices about free places for this application. */
export async function setMyPlaceAlerts(formData: FormData) {
  const booking = bookingOf(formData);
  const wanted = field(formData, "wanted");
  if (!booking || (wanted !== "on" && wanted !== "off")) redirect(moveHref({ booking, status: "not-found" }));
  const answer = await ask("my_place_alerts", { target_booking: booking, wanted: wanted === "on" });
  redirect(moveHref({ booking, status: answer === "true" ? "alerts-on" : answer === "false" ? "alerts-off" : answer === "disabled" ? "disabled" : "failed" }));
}
