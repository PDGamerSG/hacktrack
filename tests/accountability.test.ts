import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { checkinState, parseCheckinInput } from "../src/lib/checkins.ts";
import { digestLines, parseDiscordWebhook } from "../src/lib/digest.ts";
import { collapse, diffHackathon } from "../src/lib/history.ts";
import { teamLoad } from "../src/lib/load.ts";
import type { Hackathon } from "../src/lib/model.ts";
import { parsePayout, payoutReminderDue } from "../src/lib/results.ts";
import { checkpointStatus, checkpointTimes, overTrackCap, parseRulesInput, submissionChecklist } from "../src/lib/rules.ts";
import { isStale, sortTickets, urgency, type Ticket } from "../src/lib/tickets.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-12T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const hack = (over: Partial<Hackathon> = {}): Hackathon => ({
  id: crypto.randomUUID(),
  name: "Jam",
  url: "https://jam.devpost.com",
  startAt: iso(NOW - 24 * HOUR),
  endAt: iso(NOW + 48 * HOUR),
  registerBy: "",
  notes: "",
  remindEveryDays: 1,
  status: "not_submitted",
  source: "manual",
  createdAt: iso(NOW - 48 * HOUR),
  updatedAt: iso(NOW - 48 * HOUR),
  lastRemindedAt: "",
  ...over,
} as Hackathon);

const ticket = (over: Partial<Ticket>): Ticket => ({
  id: crypto.randomUUID(), number: 1, title: "t", details: "", status: "todo", priority: "normal",
  assignee: "", dueAt: "", createdAt: iso(NOW), updatedAt: iso(NOW), doneAt: "", ...over,
});

/* ---------- History ---------- */

test("history: one entry per added, changed and deleted item, with old and new values", () => {
  const a = ticket({ id: "a", number: 1, title: "Login" });
  const b = ticket({ id: "b", number: 2, title: "Deck" });
  const before = hack({ tickets: [a, b], steps: [{ id: "s", title: "Plan", stage: "plan", done: false, createdAt: "", doneAt: "" }] });
  const after = structuredClone(before);
  after.tickets![0].status = "doing";
  after.tickets![0].updatedAt = iso(NOW + 1); // bookkeeping: not reported
  after.tickets = [after.tickets![0], ticket({ id: "c", number: 3, title: "Video" })];
  after.steps![0].owner = "Sam";
  after.captain = "Alex";
  const events = diffHackathon(before, after, { actor: "Alex", device: "d1" }, iso(NOW));
  const summary = events.map((e) => `${e.kind} ${e.entity} ${e.label} ${e.changes.map((c) => `${c.field}:${c.from}>${c.to}`).join(",")}`);
  assert.deepEqual(summary.sort(), [
    "created ticket #3 Video ",
    "deleted ticket #2 Deck ",
    "updated hackathon Jam captain:>Alex",
    "updated step Plan owner:>Sam",
    "updated ticket #1 Login status:todo>doing",
  ]);
  assert.ok(events.every((e) => e.actor === "Alex" && e.device === "d1"));
  assert.equal((events.find((e) => e.kind === "deleted")!.snapshot as Ticket).title, "Deck");
});

test("history: reordering is not logged, a vote is one 'voted' entry", () => {
  const s1 = { id: "1", title: "A", stage: "plan" as const, done: false, createdAt: "", doneAt: "" };
  const s2 = { ...s1, id: "2", title: "B" };
  const t = ticket({ id: "t", number: 4, title: "Fix" });
  const before = hack({ steps: [s1, s2], tickets: [t] });
  const after = hack({ ...before, steps: [s2, s1], tickets: [{ ...t, votes: { d: { value: 1, name: "Sam", at: "" } } }] });
  const events = diffHackathon(before, after, { actor: "Sam", device: "d" });
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "voted");
  assert.deepEqual(events[0].changes, [{ field: "score", from: "0", to: "1" }]);
});

test("history: quick edits by one person merge; a batch of additions shows as one", () => {
  const e = (kind: "updated" | "created", at: number, field: string, from: string, to: string, id = "x") => ({
    id: crypto.randomUUID(), at: iso(at), actor: "Alex", device: "", entity: "step" as const, entityId: id, label: id, kind, changes: kind === "updated" ? [{ field, from, to }] : [],
  });
  const list = collapse([
    e("created", NOW, "", "", "", "p"),
    e("created", NOW, "", "", "", "q"),
    e("updated", NOW + 60_000, "title", "A", "B"),
    e("updated", NOW + 120_000, "title", "B", "C"),
  ]);
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].changes, [{ field: "title", from: "A", to: "C" }]);
  assert.equal(list[0].count, 2);
  assert.deepEqual(list[1].labels, ["q", "p"]);
});

/* ---------- Check-ins ---------- */

test("check-ins: due after a day, missing after a day and a half, only while live", () => {
  const taken = (over: Partial<Hackathon> = {}) => hack({ captain: "Alex", ...over });
  assert.equal(checkinState(taken(), NOW).state, "due"); // added 48 h ago, started 24 h ago, nothing posted
  assert.equal(checkinState(taken({ checkins: [{ id: "c", at: iso(NOW - 2 * HOUR), by: "A", health: "on_track", blockers: "", help: "", note: "" }] }), NOW).state, "ok");
  assert.equal(checkinState(taken({ startAt: iso(NOW - 40 * HOUR) }), NOW).state, "missing");
  assert.equal(checkinState(taken({ status: "submitted" }), NOW).state, "not_needed");
  assert.equal(checkinState(taken({ startAt: iso(NOW + HOUR) }), NOW).state, "not_needed");
  // Longer events check in every three days.
  assert.equal(checkinState(taken({ startAt: iso(NOW - 30 * HOUR), endAt: iso(NOW + 20 * 24 * HOUR) }), NOW).state, "ok");
  assert.equal(parseCheckinInput({ health: "fine" }).ok, false);
  assert.deepEqual(parseCheckinInput({ health: "at_risk", blockers: " API down " }), { ok: true, value: { health: "at_risk", blockers: "API down", help: "", note: "" } });
});

test("hackathons nobody took on get no check-in or checkpoint warnings", () => {
  const watched = hack({ startAt: iso(NOW - 90 * HOUR), createdAt: iso(NOW - 90 * HOUR) });
  assert.equal(checkinState(watched, NOW).state, "optional");
  assert.deepEqual(checkpointStatus(watched, NOW).late, []);
  assert.deepEqual(digestLines({ hackathons: [watched] }, NOW), []);
  const taken = { ...watched, captain: "Sam" };
  assert.equal(checkinState(taken, NOW).state, "missing");
  assert.ok(checkpointStatus(taken, NOW).late.length > 0);
  // A ticked checkpoint also counts as taking it on.
  assert.equal(checkinState({ ...watched, checkpoints: { idea: { doneAt: iso(NOW), by: "" } } }, NOW).state, "missing");
});

test("history: checkpoints read as done, bookkeeping inside records is left out", () => {
  const before = hack();
  const after = hack({ ...before, checkpoints: { idea: { doneAt: iso(NOW), by: "Sam" } }, retro: { wentWell: "Fast", improve: "", at: iso(NOW), by: "Sam" } });
  const changes = diffHackathon(before, after, { actor: "Sam", device: "" })[0].changes;
  assert.deepEqual(changes, [
    { field: "checkpoints.idea", from: "", to: "done by Sam" },
    { field: "retro.wentWell", from: "", to: "Fast" },
  ]);
});

/* ---------- Rules, checkpoints, tracks ---------- */

test("checkpoints follow the event window; the video is due two hours before the end", () => {
  const h = hack({ startAt: iso(NOW), createdAt: iso(NOW), endAt: iso(NOW + 100 * HOUR) });
  const times = Object.fromEntries(checkpointTimes(h).map((c) => [c.id, c.dueAt]));
  assert.equal(times.idea, NOW + 15 * HOUR);
  assert.equal(times.core, NOW + 50 * HOUR);
  assert.equal(times.video, NOW + 90 * HOUR);
  const short = hack({ startAt: iso(NOW), createdAt: iso(NOW), endAt: iso(NOW + 10 * HOUR) });
  assert.equal(checkpointTimes(short).find((c) => c.id === "video")!.dueAt, NOW + 8 * HOUR);
});

test("submission checklist uses the rules and targeted tracks", () => {
  const h = hack({
    rules: { criteria: [], eligibility: "Students", reusePolicy: "", videoMaxMinutes: 2, maxTracks: 1, submitter: "Alex", notes: "" },
    tracks: [
      { id: "1", name: "Best AI", sponsor: "Gemini", prize: "", requirements: "", owner: "", targeting: true, createdAt: "" },
      { id: "2", name: "Best UX", sponsor: "", prize: "", requirements: "", owner: "", targeting: true, createdAt: "" },
    ],
  });
  const items = submissionChecklist(h);
  assert.ok(items[0].includes("under 2 min"));
  assert.ok(items.includes("Eligibility confirmed for every teammate"));
  assert.ok(items.includes("“How we used Gemini” paragraph for Best AI"));
  assert.ok(items.includes("“How we used it” paragraph for Best UX"));
  assert.equal(overTrackCap(h), true);
  assert.deepEqual(parseRulesInput({ videoMaxMinutes: "3", maxTracks: -1 }), { ok: true, value: { videoMaxMinutes: 3, maxTracks: 0 } });
  const parsed = parseRulesInput({ criteria: [{ name: " Impact ", weight: 40 }, { name: "" }] });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value.criteria!.map((c) => [c.name, c.weight, c.evidence]), [["Impact", 40, ""]]);
});

/* ---------- Workload, staleness, urgency ---------- */

test("tickets in progress for a day go stale; two days for long events", () => {
  const doing = ticket({ status: "doing", updatedAt: iso(NOW - 30 * HOUR) });
  assert.equal(isStale(doing, 3, NOW), true);
  assert.equal(isStale(doing, 10, NOW), false);
  assert.equal(isStale({ ...doing, status: "todo" }, 3, NOW), false);
});

test("an overdue ticket outranks a well-voted one in the same priority", () => {
  const voted = ticket({ number: 1, votes: { a: { value: 1, name: "", at: "" }, b: { value: 1, name: "", at: "" } } });
  const overdue = ticket({ number: 2, dueAt: iso(NOW - HOUR) });
  const plain = ticket({ number: 3 });
  assert.equal(urgency(overdue, NOW), 3);
  assert.deepEqual(sortTickets([plain, voted, overdue], NOW).map((t) => t.number), [2, 1, 3]);
});

test("workload counts tickets in progress and flags deadlines within 48 hours of each other", () => {
  const a = hack({ name: "A", captain: "Sam", endAt: iso(NOW + 30 * HOUR) });
  const b = hack({ name: "B", endAt: iso(NOW + 60 * HOUR), tickets: [ticket({ assignee: "sam", status: "doing" })] });
  const c = hack({ name: "C", endAt: iso(NOW + 200 * HOUR), tickets: [ticket({ assignee: "Sam" })] });
  const [sam, alex] = teamLoad([a, b, c], ["Sam", "Alex"], NOW);
  assert.equal(sam.doing, 1);
  assert.equal(sam.open, 2);
  assert.deepEqual(sam.clashes.map(([x, y]) => `${x.name}+${y.name}`), ["A+B"]);
  assert.equal(alex.open, 0);
});

/* ---------- Results ---------- */

test("payout reminders at 14, 30 and 60 days, once each, never after paid", () => {
  const payout = (over = {}) => ({ representative: "A", amount: 100, currency: "USD", stage: "claim_email" as const, announcedAt: iso(NOW - 31 * 24 * HOUR), stageAt: {}, split: [], ...over });
  assert.equal(payoutReminderDue(hack({ payout: payout() }), NOW), 30);
  assert.equal(payoutReminderDue(hack({ payout: payout({ reminded: [14, 30] }) }), NOW), null);
  assert.equal(payoutReminderDue(hack({ payout: payout({ stage: "paid" }) }), NOW), null);
  assert.equal(payoutReminderDue(hack({ payout: payout({ announcedAt: iso(NOW - 5 * 24 * HOUR) }) }), NOW), null);
  assert.equal(parsePayout({ stage: "wired" }).ok, false);
});

/* ---------- Discord ---------- */

test("only Discord webhook addresses are accepted", () => {
  assert.deepEqual(parseDiscordWebhook(""), { ok: true, url: "" });
  assert.equal(parseDiscordWebhook("https://discord.com/api/webhooks/123/abc-DEF_9").ok, true);
  assert.equal(parseDiscordWebhook("https://discordapp.com/api/webhooks/123/abc").ok, true);
  assert.equal(parseDiscordWebhook("http://discord.com/api/webhooks/123/abc").ok, false);
  assert.equal(parseDiscordWebhook("https://evil.com/api/webhooks/123/abc").ok, false);
  assert.equal(parseDiscordWebhook("https://discord.com.evil.com/api/webhooks/1/a").ok, false);
  assert.equal(parseDiscordWebhook("https://discord.com/channels/1/2").ok, false);
});

test("the digest names what needs someone", () => {
  const lines = digestLines(
    {
      hackathons: [
        hack({ name: "Quiet", captain: "Sam" }),
        hack({ name: "Fine", checkins: [{ id: "c", at: iso(NOW - HOUR), by: "A", health: "on_track", blockers: "", help: "", note: "" }], startAt: iso(NOW - HOUR), createdAt: iso(NOW - HOUR) }),
      ],
    },
    NOW,
  );
  assert.ok(lines.some((l) => l.includes("**Quiet**: no check-in") && l.includes("(Sam)")));
  assert.ok(!lines.some((l) => l.includes("**Fine**")));
});

/* ---------- Storage: who did it, restore, team ---------- */

process.env.VERCEL_ENV = `test-${crypto.randomUUID()}`;
const env = process.env.VERCEL_ENV;
const { runAs } = await import("../src/lib/actor.ts");
const db = await import("../src/lib/db.ts");
after(async () => {
  const dir = path.join(process.cwd(), ".data");
  for (const file of await fs.readdir(dir).catch(() => [] as string[])) if (file.startsWith(`${env}-`)) await fs.rm(path.join(dir, file), { force: true });
});

const as = <T>(memberId: string, task: () => Promise<T>) => runAs({ memberId, device: "test-device" }, task);
const ok = <T extends object>(result: T | { error: string; status: number }): T => {
  if ("error" in result) assert.fail(`${result.status} ${result.error}`);
  return result as T;
};

test("storage: changes are recorded with the sender's team name, and deleted items can be put back", async () => {
  const alex = ok(await db.addMember("Alex")).member;
  const added = await as(alex.id, () => db.addHackathon({ name: "Store Jam", url: `https://store-${crypto.randomUUID()}.devpost.com`, startAt: iso(NOW), endAt: iso(NOW + 72 * HOUR), registerBy: "", notes: "", remindEveryDays: 1, status: "not_submitted", source: "manual" } as never));
  const id = added.hackathon.id;
  const h = ok(await as(alex.id, () => db.addTicket(id, { title: "Ship it", details: "", status: "todo", priority: "normal", assignee: "", dueAt: "" }))).hackathon;
  const ticketId = h.tickets![0].id;
  ok(await as(alex.id, () => db.deleteTicket(id, ticketId)));
  const deleted = (await db.readHistory(id)).find((e) => e.kind === "deleted")!;
  assert.equal(deleted.actor, "Alex");
  assert.equal(deleted.device, "test-device");
  const restored = ok(await as(alex.id, () => db.restoreFromHistory(id, deleted.id))).hackathon;
  assert.equal(restored.tickets![0].number, 1);
  const again = await db.restoreFromHistory(id, deleted.id);
  assert.ok("error" in again && again.status === 409);
  const kinds = (await db.readHistory(id)).map((e) => e.kind);
  assert.deepEqual(kinds, ["created", "created", "deleted", "restored"]);
  // The next ticket does not reuse the restored number.
  const next = ok(await db.addTicket(id, { title: "Next", details: "", status: "todo", priority: "normal", assignee: "", dueAt: "" })).hackathon;
  assert.equal(next.tickets!.at(-1)!.number, 2);
});

test("storage: renaming a person renames them on tickets, steps and captaincy", async () => {
  const sam = ok(await db.addMember("Sam")).member;
  assert.equal(ok(await db.addMember(" sam ")).existed, true);
  const added = await db.addHackathon({ name: "Rename Jam", url: `https://rename-${crypto.randomUUID()}.devpost.com`, startAt: iso(NOW), endAt: iso(NOW + 72 * HOUR), registerBy: "", notes: "", remindEveryDays: 1, status: "not_submitted", source: "manual" } as never);
  const id = added.hackathon.id;
  ok(await db.updateFields(id, { captain: "Sam" }));
  ok(await db.addSteps(id, [{ title: "Plan", stage: "plan", owner: "Sam" }]));
  ok(await db.addTicket(id, { title: "Deck", details: "", status: "todo", priority: "normal", assignee: "Sam", dueAt: "" }));
  ok(await db.renameMember(sam.id, "Samira"));
  const h = (await db.readDatabase()).hackathons.find((x) => x.id === id)!;
  assert.equal(h.captain, "Samira");
  assert.equal(h.steps![0].owner, "Samira");
  assert.equal(h.tickets![0].assignee, "Samira");
});

test("storage: checklist, track tickets and retro actions are not duplicated", async () => {
  const added = await db.addHackathon({ name: "Plan Jam", url: `https://plan-${crypto.randomUUID()}.devpost.com`, startAt: iso(NOW), endAt: iso(NOW + 72 * HOUR), registerBy: "", notes: "", remindEveryDays: 1, status: "not_submitted", source: "manual" } as never);
  const id = added.hackathon.id;
  const first = ok(await db.addChecklist(id)).hackathon.steps!.length;
  assert.ok(first >= 7);
  const second = await db.addChecklist(id);
  assert.ok("error" in second && second.status === 409);
  const track = ok(await db.addTrack(id, { name: "Best AI", sponsor: "Gemini", prize: "", requirements: "Use Gemini", owner: "Alex", targeting: true })).hackathon.tracks![0];
  const made = ok(await db.makeTrackTickets(id, track.id)).hackathon.tickets!;
  assert.deepEqual(made.map((t) => [t.title, t.assignee, t.priority]), [
    ["Best AI: meet the requirements", "Alex", "high"],
    ["Best AI: write “how we used Gemini”", "Alex", "high"],
  ]);
  const twice = await db.makeTrackTickets(id, track.id);
  assert.ok("error" in twice && twice.status === 409);
  for (let i = 0; i < 3; i++) ok(await db.addRetroAction(id, { title: `Action ${i}`, assignee: "Alex", dueAt: iso(NOW + 24 * HOUR) }));
  const fourth = await db.addRetroAction(id, { title: "Too many", assignee: "Alex", dueAt: iso(NOW) });
  assert.ok("error" in fourth && fourth.status === 409);
});

test("storage: a check-in needs a name; submission stage and status stay in step", async () => {
  const priya = ok(await db.addMember("Priya")).member;
  const added = await db.addHackathon({ name: "Sync Jam", url: `https://sync-${crypto.randomUUID()}.devpost.com`, startAt: iso(NOW), endAt: iso(NOW + 72 * HOUR), registerBy: "", notes: "", remindEveryDays: 1, status: "not_submitted", source: "manual" } as never);
  const id = added.hackathon.id;
  const anon = await db.addCheckin(id, { health: "on_track", blockers: "", help: "", note: "" });
  assert.ok("error" in anon && anon.status === 400);
  const signed = ok(await as(priya.id, () => db.addCheckin(id, { health: "at_risk", blockers: "API", help: "", note: "" }))).hackathon;
  assert.equal(signed.checkins![0].by, "Priya");
  assert.equal(ok(await db.updateFields(id, { submission: "visible" })).hackathon.status, "submitted");
  assert.equal(ok(await db.updateFields(id, { submission: "draft" })).hackathon.status, "not_submitted");
  const marked = ok(await db.updateHackathon(id, { status: "submitted" } as never)).hackathon;
  assert.equal(marked?.submission, "submitted");
});
