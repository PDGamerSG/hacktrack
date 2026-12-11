import type { NextRequest } from "next/server";
import { addSteps } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseStepInput, STARTER_STEPS, type Step } from "@/lib/workflow";

/** Adds a step. Body: { title, stage }, or { starter: true } for the suggested workflow. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (body && typeof body === "object" && (body as { starter?: unknown }).starter === true)
    return respond(await addSteps(id, STARTER_STEPS, { onlyIfEmpty: true }), 201);
  const parsed = parseStepInput(body);
  if (!parsed.ok) return badRequest(parsed.error);
  const { title, stage } = parsed.value as Pick<Step, "title" | "stage">;
  return respond(await addSteps(id, [{ title, stage }]), 201);
}
