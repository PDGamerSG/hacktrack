import type { NextRequest } from "next/server";
import { parseCheckinInput } from "@/lib/checkins";
import { addCheckin } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string }> };

/** Posts a check-in: { health, blockers, help, note }. Signed with the sender's team name. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const parsed = parseCheckinInput(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await addCheckin(id, parsed.value), 201);
}
