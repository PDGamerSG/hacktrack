import type { NextRequest } from "next/server";
import { markCheckpoint } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string }> };

/** Ticks or unticks a checkpoint: { checkpoint, done }. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { checkpoint?: unknown; done?: unknown } | null;
  if (!body || typeof body.checkpoint !== "string" || typeof body.done !== "boolean") return badRequest("Send { checkpoint, done }.");
  return respond(await markCheckpoint(id, body.checkpoint, body.done));
}
