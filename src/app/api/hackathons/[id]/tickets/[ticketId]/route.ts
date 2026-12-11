import type { NextRequest } from "next/server";
import { deleteTicket, updateTicket } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseTicketInput } from "@/lib/tickets";

type Params = { params: Promise<{ id: string; ticketId: string }> };

/** Changes a ticket: any of { title, details, status, priority, assignee, dueAt }. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, ticketId } = await params;
  const parsed = parseTicketInput(await request.json().catch(() => null), true);
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await updateTicket(id, ticketId, parsed.value));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, ticketId } = await params;
  return respond(await deleteTicket(id, ticketId));
}
