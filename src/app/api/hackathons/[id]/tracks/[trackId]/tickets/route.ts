import type { NextRequest } from "next/server";
import { makeTrackTickets } from "@/lib/db";
import { respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string; trackId: string }> };

/** Makes the tickets a targeted prize track needs, for its owner. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id, trackId } = await params;
  return respond(await makeTrackTickets(id, trackId), 201);
}
