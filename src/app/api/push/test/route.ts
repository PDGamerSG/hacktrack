import { NextResponse, type NextRequest } from "next/server";
import { readDatabase } from "@/lib/db";
import { broadcast } from "@/lib/push";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { endpoint?: unknown };
  const db = await readDatabase();
  const target = db.subscriptions.filter((s) => s.endpoint === body.endpoint);
  if (!target.length) return NextResponse.json({ error: "This device is not subscribed." }, { status: 404 });
  const result = await broadcast(
    [{ title: "Hacktrack reminders are on", body: "You will get deadline reminders on this device.", url: "/timeline", tag: "test" }],
    target,
  );
  return NextResponse.json(result, { status: result.sent ? 200 : 502 });
}
