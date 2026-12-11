import { after, type NextRequest } from "next/server";
import { updateFields, type FieldsPatch } from "@/lib/db";
import { syncHackathon, syncQuietly } from "@/lib/gcal";
import { badRequest, respond } from "@/lib/respond";
import { parseOutcome, parsePayout, parseRetro } from "@/lib/results";
import { parseRulesInput, SUBMISSION_STAGES } from "@/lib/rules";

type Params = { params: Promise<{ id: string }> };

const name = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : null);

/** Changes the captain, submission stage, rules, result, payout or retro. Send only what changes. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return badRequest("Send a JSON object.");
  const patch: FieldsPatch = {};
  if ("captain" in body) {
    const captain = name(body.captain);
    if (captain === null) return badRequest("Captain must be a name.");
    patch.captain = captain;
  }
  if ("submission" in body) {
    const stage = SUBMISSION_STAGES.find((s) => s.id === body.submission);
    if (!stage) return badRequest("Unknown submission stage.");
    patch.submission = stage.id;
  }
  if ("placeholderVideo" in body) patch.placeholderVideo = body.placeholderVideo === true;
  if ("rules" in body) {
    const parsed = parseRulesInput(body.rules);
    if (!parsed.ok) return badRequest(parsed.error);
    patch.rules = parsed.value;
  }
  if ("outcome" in body) {
    const parsed = parseOutcome(body.outcome);
    if (!parsed.ok) return badRequest(parsed.error);
    patch.outcome = parsed.value;
  }
  if ("payout" in body) {
    const parsed = parsePayout(body.payout);
    if (!parsed.ok) return badRequest(parsed.error);
    patch.payout = parsed.value;
  }
  if ("retro" in body) {
    const parsed = parseRetro(body.retro);
    if (!parsed.ok) return badRequest(parsed.error);
    patch.retro = parsed.value;
  }
  if (!Object.keys(patch).length) return badRequest("Nothing to change.");
  const result = await updateFields(id, patch);
  // The deadline event shows whether it was submitted.
  if ("hackathon" in result && patch.submission !== undefined) after(() => syncQuietly(() => syncHackathon(result.hackathon)));
  return respond(result);
}
