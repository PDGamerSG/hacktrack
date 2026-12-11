import type { NextRequest } from "next/server";
import { restoreFromHistory } from "@/lib/db";
import { respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string; eventId: string }> };

/** Puts back a deleted step, ticket, link, check-in or prize track. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id, eventId } = await params;
  return respond(await restoreFromHistory(id, eventId));
}
