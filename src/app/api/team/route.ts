import { NextResponse, type NextRequest } from "next/server";
import { addMember, readDatabase } from "@/lib/db";
import { badRequest } from "@/lib/respond";
import { parseMemberName } from "@/lib/team";

export async function GET() {
  return NextResponse.json({ team: (await readDatabase()).team });
}

/** Adds a person to the team list: { name }. Adding a name already there returns that person. */
export async function POST(request: NextRequest) {
  const parsed = parseMemberName(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  const result = await addMember(parsed.name);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ member: result.member }, { status: result.existed ? 200 : 201 });
}
