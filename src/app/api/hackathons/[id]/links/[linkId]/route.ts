import type { NextRequest } from "next/server";
import { deleteLink, updateLink } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseLinkInput } from "@/lib/workflow";

type Params = { params: Promise<{ id: string; linkId: string }> };

/** Changes a link's address, type or label. Body: any of { url, kind, label }. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, linkId } = await params;
  const parsed = parseLinkInput(await request.json().catch(() => null), true);
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await updateLink(id, linkId, parsed.value));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, linkId } = await params;
  return respond(await deleteLink(id, linkId));
}
