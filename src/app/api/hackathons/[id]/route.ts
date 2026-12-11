import { after, NextResponse, type NextRequest } from "next/server";
import { deleteHackathon, updateHackathon } from "@/lib/db";
import { removeHackathonEvents, syncHackathon, syncQuietly } from "@/lib/gcal";
import { parseHackathonInput } from "@/lib/model";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = parseHackathonInput(await request.json().catch(() => null), true);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await updateHackathon(id, parsed.value);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  const saved = result.hackathon;
  after(() => syncQuietly(() => syncHackathon(saved)));
  return NextResponse.json({ hackathon: saved });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await deleteHackathon(id))) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  after(() => syncQuietly(() => removeHackathonEvents(id)));
  return NextResponse.json({ ok: true });
}
