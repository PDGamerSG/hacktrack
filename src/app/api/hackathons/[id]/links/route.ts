import type { NextRequest } from "next/server";
import { addLink } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseLinkInput, type LinkInput } from "@/lib/workflow";

/** Saves a link. Body: { url, kind?, label? }; a missing kind is guessed from the address. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = parseLinkInput(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await addLink(id, parsed.value as LinkInput), 201);
}
