import { NextResponse, type NextRequest } from "next/server";
import { removeMember, updateMember } from "@/lib/db";
import { badRequest } from "@/lib/respond";
import { parseMemberPatch } from "@/lib/team";

type Params = { params: Promise<{ memberId: string }> };

/** Renames a person (everywhere their name appears) or sets their reminder email: { name?, email? }. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { memberId } = await params;
  const parsed = parseMemberPatch(await request.json().catch(() => null));
  if (!parsed.ok) return badRequest(parsed.error);
  const result = await updateMember(memberId, parsed.value);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ member: result.member });
}

/** Takes a person off the list. Their name stays on what they did. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const result = await removeMember((await params).memberId);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
