import type { NextRequest } from "next/server";
import { reorderSteps } from "@/lib/db";
import { badRequest, respond } from "@/lib/respond";
import { MAX_STEPS, STAGES, isStage, type StageId } from "@/lib/workflow";

/** Saves the step order set by dragging. Body: { order: { plan: [ids], design: [ids], … } }, top first. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { order?: unknown } | null;
  const order = body?.order;
  if (!order || typeof order !== "object" || Array.isArray(order)) return badRequest("Send the steps of each stage in their new order.");
  const entries = Object.entries(order as Record<string, unknown>);
  if (!entries.every(([stage, ids]) => isStage(stage) && Array.isArray(ids) && ids.every((x) => typeof x === "string" && x.length <= 64)))
    return badRequest(`Stages are ${STAGES.map((s) => s.id).join(", ")}, each with a list of step ids.`);
  const all = entries.flatMap(([, ids]) => ids as string[]);
  if (all.length > MAX_STEPS) return badRequest("Too many steps.");
  if (new Set(all).size !== all.length) return badRequest("Each step can appear once.");
  return respond(await reorderSteps(id, order as Partial<Record<StageId, string[]>>));
}
