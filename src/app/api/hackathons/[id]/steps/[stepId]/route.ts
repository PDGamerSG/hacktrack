import type { NextRequest } from "next/server";
import { deleteStep, updateStep } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { parseStepInput } from "@/lib/workflow";

type Params = { params: Promise<{ id: string; stepId: string }> };

/** Renames a step, moves it to another stage or ticks it off. Body: any of { title, stage, done }. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id, stepId } = await params;
  const parsed = parseStepInput(await request.json().catch(() => null), true);
  if (!parsed.ok) return badRequest(parsed.error);
  return respond(await updateStep(id, stepId, parsed.value));
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, stepId } = await params;
  return respond(await deleteStep(id, stepId));
}
