import { NextResponse } from "next/server";
import type { Hackathon } from "./model.ts";

/** Sends a storage result: the changed hackathon, or the error with its status. */
export function respond(result: { hackathon: Hackathon } | { error: string; status: number }, status = 200) {
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ hackathon: result.hackathon }, { status });
}

export const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });
