import { NextResponse, type NextRequest } from "next/server";
import { reorderHackathons } from "@/lib/db";

/** Saves the timeline order set by dragging. Body: { ids: string[] }, first card first. */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length > 1000 || !ids.every((id) => typeof id === "string" && id.length <= 64))
    return NextResponse.json({ error: "Send the hackathon ids in their new order." }, { status: 400 });
  if (new Set(ids).size !== ids.length) return NextResponse.json({ error: "Each hackathon can appear once." }, { status: 400 });
  const changed = await reorderHackathons(ids);
  return NextResponse.json({ ok: true, changed });
}
