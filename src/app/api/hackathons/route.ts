import { after, NextResponse, type NextRequest } from "next/server";
import { addHackathon, listHackathons } from "@/lib/db";
import { syncHackathon, syncQuietly } from "@/lib/gcal";
import { parseHackathonInput, sortByDeadline, type HackathonInput } from "@/lib/model";

export async function GET() {
  return NextResponse.json({ hackathons: sortByDeadline(await listHackathons()) });
}

export async function POST(request: NextRequest) {
  const parsed = parseHackathonInput(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await addHackathon(parsed.value as HackathonInput);
  if (result.duplicate)
    return NextResponse.json({ error: `Already added as “${result.hackathon.name}”.`, hackathon: result.hackathon }, { status: 409 });
  after(() => syncQuietly(() => syncHackathon(result.hackathon)));
  return NextResponse.json({ hackathon: result.hackathon }, { status: 201 });
}
