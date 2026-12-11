import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { applyVote, parseTicketInput, parseVoteInput, samePerson, sortTickets, ticketCounts, voteScore, type Ticket } from "../src/lib/tickets.ts";

test("ticket input: title required, sensible defaults", () => {
  assert.deepEqual(parseTicketInput({ title: " Fix login " }), {
    ok: true,
    value: { title: "Fix login", details: "", status: "todo", priority: "normal", assignee: "", dueAt: "" },
  });
  assert.equal(parseTicketInput({ title: "" }).ok, false);
  assert.equal(parseTicketInput({ title: "x", status: "blocked" }).ok, false);
  assert.equal(parseTicketInput({ title: "x", priority: "urgent" }).ok, false);
  assert.equal(parseTicketInput({ title: "x", dueAt: "someday" }).ok, false);
  assert.deepEqual(parseTicketInput({ title: "x", dueAt: "2026-12-20T10:00:00Z" }, false).ok, true);
});

test("ticket changes are partial", () => {
  assert.deepEqual(parseTicketInput({ status: "doing", assignee: " Ana " }, true), { ok: true, value: { status: "doing", assignee: "Ana" } });
  assert.deepEqual(parseTicketInput({ dueAt: "" }, true), { ok: true, value: { dueAt: "" } });
  assert.equal(parseTicketInput({}, true).ok, false);
});

const t = (over: Partial<Ticket>): Ticket => ({
  id: crypto.randomUUID(), number: 1, title: "t", details: "", status: "todo", priority: "normal",
  assignee: "", dueAt: "", createdAt: "", updatedAt: "", doneAt: "", ...over,
});

test("open tickets by priority, due date, number; done last", () => {
  const list = [
    t({ number: 1, status: "done", doneAt: "2026-12-01T00:00:00Z" }),
    t({ number: 2, priority: "low" }),
    t({ number: 3 }),
    t({ number: 4, priority: "high" }),
    t({ number: 5, dueAt: "2026-12-12T00:00:00Z" }),
    t({ number: 6, status: "done", doneAt: "2026-12-05T00:00:00Z" }),
  ];
  assert.deepEqual(sortTickets(list).map((x) => x.number), [4, 5, 3, 2, 6, 1]);
});

test("counts", () => {
  assert.deepEqual(ticketCounts([t({}), t({ assignee: "Ana" }), t({ status: "doing" }), t({ status: "done" })]), {
    todo: 2, doing: 1, done: 1, open: 3, unassigned: 2,
  });
  assert.deepEqual(ticketCounts(undefined), { todo: 0, doing: 0, done: 0, open: 0, unassigned: 0 });
  assert.ok(samePerson("Aditya ", "aditya"));
});

test("votes: one per device, take back, flip", () => {
  let x = t({});
  x = applyVote(x, "dev-a", 1, "Ana", "now");
  x = applyVote(x, "dev-a", 1, "Ana", "now");
  assert.equal(voteScore(x), 1, "voting twice from one device counts once");
  x = applyVote(x, "dev-a", -1, "Ana", "now");
  assert.equal(voteScore(x), -1);
  x = applyVote(x, "dev-a", 0, "Ana", "now");
  assert.equal(voteScore(x), 0);
  assert.deepEqual(x.votes, {});
});

test("votes move the priority one level at a time and start again", () => {
  let x = t({ priority: "low" });
  for (const dev of ["a", "b", "c"]) x = applyVote(x, dev, 1, dev, "t1");
  assert.equal(x.priority, "normal");
  assert.deepEqual(x.votes, {});
  assert.deepEqual(x.voteMove, { from: "low", to: "normal", at: "t1" });
  for (const dev of ["a", "b", "c"]) x = applyVote(x, dev, 1, dev, "t2");
  assert.equal(x.priority, "high");
  for (const dev of ["a", "b", "c", "d"]) x = applyVote(x, dev, 1, dev, "t3");
  assert.equal(x.priority, "high", "High is the top");
  assert.equal(voteScore(x), 4, "at the top the score keeps counting");

  let y = t({ priority: "normal" });
  y = applyVote(y, "a", -1, "a", "t");
  y = applyVote(y, "b", 1, "b", "t");
  y = applyVote(y, "c", -1, "c", "t");
  y = applyVote(y, "d", -1, "d", "t");
  assert.equal(y.priority, "normal", "net -2 is not enough");
  y = applyVote(y, "e", -1, "e", "t");
  assert.equal(y.priority, "low");
  assert.deepEqual(y.voteMove, { from: "normal", to: "low", at: "t" });
});

test("higher score first within a priority", () => {
  const plain = t({ number: 1 });
  const liked = applyVote(applyVote(t({ number: 2 }), "a", 1, "", "t"), "b", 1, "", "t");
  const disliked = applyVote(t({ number: 3 }), "a", -1, "", "t");
  const high = t({ number: 4, priority: "high" });
  assert.deepEqual(sortTickets([disliked, plain, liked, high]).map((x) => x.number), [4, 2, 1, 3]);
});

test("vote input", () => {
  assert.deepEqual(parseVoteInput({ voter: "d1", value: -1, name: " Ana " }), { ok: true, value: { voter: "d1", value: -1, name: "Ana" } });
  assert.equal(parseVoteInput({ voter: "d1", value: 2 }).ok, false);
  assert.equal(parseVoteInput({ value: 1 }).ok, false);
});

// Storage: a throwaway local file.
process.env.VERCEL_ENV = `test-${crypto.randomUUID()}`;
delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
const db = await import("../src/lib/db.ts");
after(() => fs.rm(path.join(process.cwd(), ".data", `${process.env.VERCEL_ENV}-db.json`), { force: true }));

async function newHackathon() {
  const added = await db.addHackathon({
    name: "Tickets test", url: `https://example.com/${crypto.randomUUID()}`, startAt: "", endAt: "2030-01-01T00:00:00.000Z",
    status: "not_submitted", remindEveryDays: 0, notes: "", source: "manual",
  });
  return added.hackathon.id;
}
const base = { details: "", status: "todo", priority: "normal", assignee: "", dueAt: "" } as const;
const ok = <T extends object>(r: T | { error: string; status: number }) => {
  assert.ok(!("error" in r), JSON.stringify(r));
  return r as T;
};

test("tickets get numbers that are never reused", async () => {
  const id = await newHackathon();
  const a = ok(await db.addTicket(id, { ...base, title: "A" }));
  const b = ok(await db.addTicket(id, { ...base, title: "B" }));
  assert.deepEqual(b.hackathon.tickets!.map((x) => x.number), [1, 2]);
  ok(await db.deleteTicket(id, b.hackathon.tickets![1].id));
  const c = ok(await db.addTicket(id, { ...base, title: "C" }));
  assert.deepEqual(c.hackathon.tickets!.map((x) => x.number), [1, 3]);
  assert.ok(a);
});

test("ticket status, assignee and done time", async () => {
  const id = await newHackathon();
  const added = ok(await db.addTicket(id, { ...base, title: "Demo video" }));
  const ticketId = added.hackathon.tickets![0].id;
  const taken = ok(await db.updateTicket(id, ticketId, { assignee: "Ana", status: "doing" }));
  assert.equal(taken.hackathon.tickets![0].assignee, "Ana");
  assert.equal(taken.hackathon.tickets![0].doneAt, "");
  const done = ok(await db.updateTicket(id, ticketId, { status: "done" }));
  assert.ok(done.hackathon.tickets![0].doneAt);
  const reopened = ok(await db.updateTicket(id, ticketId, { status: "todo" }));
  assert.equal(reopened.hackathon.tickets![0].doneAt, "");
  assert.deepEqual(await db.updateTicket(id, "nope", { status: "done" }), { error: "Ticket not found. Someone may have deleted it.", status: 404 });
});

test("a step moved to another stage goes to the end of it", async () => {
  const id = await newHackathon();
  const r = ok(await db.addSteps(id, [
    { title: "p1", stage: "plan" },
    { title: "b1", stage: "build" },
    { title: "b2", stage: "build" },
  ]));
  const p1 = r.hackathon.steps![0];
  const moved = ok(await db.updateStep(id, p1.id, { stage: "build" }));
  assert.deepEqual(moved.hackathon.steps!.filter((s) => s.stage === "build").map((s) => s.title), ["b1", "b2", "p1"]);
});

test("dragged step order: within and across stages, keeping steps added meanwhile", async () => {
  const id = await newHackathon();
  const r = ok(await db.addSteps(id, [
    { title: "p1", stage: "plan" },
    { title: "p2", stage: "plan" },
    { title: "d1", stage: "design" },
  ]));
  const [p1, p2, d1] = r.hackathon.steps!;
  // Someone else adds a design step after this page loaded.
  ok(await db.addSteps(id, [{ title: "d2 (new)", stage: "design" }]));
  // This page moves p1 under design, above d1, and leaves p2 in planning.
  const saved = ok(await db.reorderSteps(id, { plan: [p2.id], design: [p1.id, d1.id], build: ["deleted-meanwhile"] }));
  const by = (stage: string) => saved.hackathon.steps!.filter((s) => s.stage === stage).map((s) => s.title);
  assert.deepEqual(by("plan"), ["p2"]);
  assert.deepEqual(by("design"), ["p1", "d1", "d2 (new)"]);
  assert.deepEqual(by("build"), []);
  assert.equal(saved.hackathon.steps!.length, 4);
});

test("voting through storage: done tickets refuse, a set priority clears votes", async () => {
  const id = await newHackathon();
  const ticketId = ok(await db.addTicket(id, { ...base, title: "Pitch" })).hackathon.tickets![0].id;
  let r = ok(await db.voteTicket(id, ticketId, { voter: "a", value: 1, name: "Ana" }));
  r = ok(await db.voteTicket(id, ticketId, { voter: "b", value: 1, name: "Sam" }));
  assert.equal(voteScore(r.hackathon.tickets![0]), 2);
  assert.equal(r.hackathon.tickets![0].votes!.b.name, "Sam");
  r = ok(await db.updateTicket(id, ticketId, { priority: "low" }));
  assert.equal(r.hackathon.tickets![0].votes, undefined, "setting the priority by hand clears the votes");
  ok(await db.updateTicket(id, ticketId, { status: "done" }));
  const refused = await db.voteTicket(id, ticketId, { voter: "a", value: 1, name: "" });
  assert.equal("status" in refused && refused.status, 409);
  assert.equal("status" in (await db.voteTicket(id, "nope", { voter: "a", value: 1, name: "" })), true);
});

test("votes sent at the same time all count", async () => {
  const id = await newHackathon();
  const ticketId = ok(await db.addTicket(id, { ...base, title: "Popular", priority: "high" })).hackathon.tickets![0].id;
  await Promise.all(["a", "b", "c", "d", "e"].map((voter) => db.voteTicket(id, ticketId, { voter, value: 1, name: voter })));
  const h = (await db.listHackathons()).find((x) => x.id === id)!;
  assert.equal(voteScore(h.tickets![0]), 5);
});
