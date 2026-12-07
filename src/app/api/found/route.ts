import { NextResponse } from "next/server";
import { readFound, refreshFound } from "@/lib/discovery";

export const maxDuration = 120;

export async function GET() {
  return NextResponse.json((await readFound()).catalog);
}

/** Manual "check now" from the Found page. */
export async function POST() {
  try {
    const { catalog, newEvents } = await refreshFound();
    return NextResponse.json({ checkedAt: catalog.checkedAt, total: catalog.events.length, newCount: newEvents.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Refresh failed." }, { status: 502 });
  }
}
