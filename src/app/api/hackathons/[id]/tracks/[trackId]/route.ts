import type { NextRequest } from "next/server";
import { deleteTrack, updateTrack } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseTrackInput } from "@/lib/rules";

type Params = { params: Promise<{ id: string; trackId: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, trackId } = await params;
  const parsed = parseTrackInput(await request.json().catch(() => null), true);
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await updateTrack(id, trackId, parsed.value));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, trackId } = await params;
  return respond(await deleteTrack(id, trackId));
}
