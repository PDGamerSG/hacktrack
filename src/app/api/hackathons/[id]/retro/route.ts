import type { NextRequest } from "next/server";
import { addRetroAction } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string }> };

/** Adds a retro action item as a ticket: { title, assignee, dueAt }. Both a person and a date are required. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const title = typeof b?.title === "string" ? b.title.trim().slice(0, 300) : "";
  const assignee = typeof b?.assignee === "string" ? b.assignee.trim().slice(0, 80) : "";
  const due = typeof b?.dueAt === "string" && Number.isFinite(Date.parse(b.dueAt)) ? new Date(b.dueAt).toISOString() : "";
  if (!title) return badRequest("Write the action.");
  if (!assignee || !due) return badRequest("An action needs a person and a date, or it won't get done.");
  return respond(await addRetroAction(id, { title, assignee, dueAt: due }), 201);
}
