import { z } from "zod";
import { askModel } from "./ai.ts";
import type { AiConfig } from "./ai-providers.ts";
import { readPage } from "./enrich.ts";
import { MAX_CRITERIA, MAX_TRACKS, type Rules, type TrackInput } from "./rules.ts";

const Found = z.object({
  criteria: z
    .array(z.object({ name: z.string(), weight: z.number().describe("Percent of the score, 0 if no weights are given.") }))
    .describe("Judging criteria in the order listed."),
  eligibility: z.string().describe("Who may enter: age, country, student status, team size. Empty if not stated."),
  reuse_policy: z.string().describe("What the rules say about work started before the event, or reusing older projects. Empty if not stated."),
  video_max_minutes: z.number().describe("Longest demo video allowed in minutes, 0 if not stated."),
  max_tracks: z.number().describe("How many prize tracks or categories one project may enter, 0 if not limited or not stated."),
  tracks: z
    .array(
      z.object({
        name: z.string(),
        sponsor: z.string().describe("Sponsor name, empty for the main prizes."),
        prize: z.string().describe("Prize as stated, e.g. '$1,000' or 'Swag'."),
        requirements: z.string().describe("What a project must do to qualify for this track. Empty if nothing extra."),
      }),
    )
    .describe("Prizes and sponsor tracks."),
});

/** Reads the hackathon page with the configured AI service and returns what the rules say. Only what the page states. */
export async function extractRules(ai: AiConfig, url: string): Promise<{ rules: Partial<Rules>; tracks: TrackInput[] }> {
  const page = await readPage(url);
  const out = await askModel(ai, {
    schema: Found,
    maxTokens: 6000,
    timeoutMs: 60_000,
    system:
      "You read a hackathon's page and list what its rules require, for a team's checklist. Report only what the page states; leave a field empty or 0 when it is not stated. Keep each text short.",
    prompt: `Hackathon page: ${url}\nTitle: ${page.title}\n\nPage text:\n${page.text}`,
  });
  const clip = (s: string, n: number) => s.trim().slice(0, n);
  const count = (n: number, max: number) => (Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), max) : 0);
  return {
    rules: {
      criteria: out.criteria.slice(0, MAX_CRITERIA).map((c) => ({ id: crypto.randomUUID(), name: clip(c.name, 120), weight: count(c.weight, 100), evidence: "" })).filter((c) => c.name),
      eligibility: clip(out.eligibility, 2000),
      reusePolicy: clip(out.reuse_policy, 2000),
      videoMaxMinutes: count(out.video_max_minutes, 60),
      maxTracks: count(out.max_tracks, 50),
    },
    tracks: out.tracks
      .slice(0, MAX_TRACKS)
      .map((t) => ({ name: clip(t.name, 200), sponsor: clip(t.sponsor, 120), prize: clip(t.prize, 120), requirements: clip(t.requirements, 2000), owner: "", targeting: false }))
      .filter((t) => t.name),
  };
}
