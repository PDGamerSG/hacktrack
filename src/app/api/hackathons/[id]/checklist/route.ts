import type { NextRequest } from "next/server";
import { addChecklist } from "@/lib/db";
import { respond } from "@/lib/respond";

type Params = { params: Promise<{ id: string }> };

/** Adds the submission checklist, drawn from the rules, to the Submission stage. */
export async function POST(_request: NextRequest, { params }: Params) {
  return respond(await addChecklist((await params).id), 201);
}
