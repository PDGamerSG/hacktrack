import type { NextRequest } from "next/server";
import { voteTicket } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseVoteInput } from "@/lib/tickets";

type Params = { params: Promise<{ id: string; ticketId: string }> };

/** Sets this device's vote on a ticket: { voter, value: 1 | -1 | 0, name }. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { id, ticketId } = await params;
  const parsed = parseVoteInput(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await voteTicket(id, ticketId, parsed.value));
}
