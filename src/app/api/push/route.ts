import { NextResponse, type NextRequest } from "next/server";
import { removeSubscriptions, saveSubscription } from "@/lib/db";
import { pushConfigured } from "@/lib/push";

interface Body {
  subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  label?: unknown;
  endpoint?: unknown;
}

export async function POST(request: NextRequest) {
  if (!pushConfigured()) return NextResponse.json({ error: "Push keys are not configured on the server." }, { status: 503 });
  const body = (await request.json().catch(() => ({}))) as Body;
  const s = body.subscription;
  const endpoint = typeof s?.endpoint === "string" ? s.endpoint : "";
  const p256dh = typeof s?.keys?.p256dh === "string" ? s.keys.p256dh : "";
  const auth = typeof s?.keys?.auth === "string" ? s.keys.auth : "";
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth)
    return NextResponse.json({ error: "Invalid push subscription." }, { status: 400 });
  const label = typeof body.label === "string" ? body.label.slice(0, 80) : "Device";
  await saveSubscription({ endpoint, keys: { p256dh, auth }, label });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Body;
  if (typeof body.endpoint === "string") await removeSubscriptions([body.endpoint]);
  return NextResponse.json({ ok: true });
}
