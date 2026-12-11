import { NextResponse, type NextRequest } from "next/server";
import { readDatabase, saveLinkChecks } from "@/lib/db";
import { checkLinks } from "@/lib/link-check";
import { respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 60;

/** Opens every saved link without signing in and records which ones a judge could not open. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const h = (await readDatabase()).hackathons.find((x) => x.id === id);
  if (!h) return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  if (!h.links?.length) return NextResponse.json({ error: "No links to check." }, { status: 400 });
  return respond(await saveLinkChecks(id, await checkLinks(h.links)));
}
