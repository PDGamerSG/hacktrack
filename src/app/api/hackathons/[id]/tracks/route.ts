import type { NextRequest } from "next/server";
import { addTrack } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseTrackInput, type TrackInput } from "@/lib/rules";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const parsed = parseTrackInput(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await addTrack(id, parsed.value as TrackInput), 201);
}
