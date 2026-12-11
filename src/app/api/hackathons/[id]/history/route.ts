import { NextResponse, type NextRequest } from "next/server";
import { readHistory } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

/** The hackathon's change history, newest first. */
export async function GET(_request: NextRequest, { params }: Params) {
  const events = await readHistory((await params).id);
  return NextResponse.json({ events: events.reverse() });
}
