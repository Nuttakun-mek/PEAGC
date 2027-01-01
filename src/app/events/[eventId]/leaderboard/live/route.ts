import { loadPublicLeaderboard } from "@/lib/events/public";

/**
 * GET /events/<id>/leaderboard/live: the standings as data, asked every ten seconds by every open
 * leaderboard. Public and the same for everybody; loadPublicLeaderboard works them out at most once
 * every few seconds. Nothing on the way may keep a copy, or an announced result would show late.
 */
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const board = await loadPublicLeaderboard(eventId);
  return Response.json(board, { headers: { "Cache-Control": "no-store" }, status: board ? 200 : 404 });
}
