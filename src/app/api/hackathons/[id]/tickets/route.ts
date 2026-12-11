import type { NextRequest } from "next/server";
import { addTicket } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseTicketInput, type TicketInput } from "@/lib/tickets";

/** Opens a ticket. Body: { title, details?, status?, priority?, assignee?, dueAt? }. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = parseTicketInput(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await addTicket(id, parsed.value as TicketInput), 201);
}
