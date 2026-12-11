import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { guessLinkKind, linkText, parseLinkInput, parseStepInput, STARTER_STEPS, STAGES, stepProgress } from "../src/lib/workflow.ts";

test("step input needs a title and a known stage", () => {
  assert.deepEqual(parseStepInput({ title: "  Sketch the flow ", stage: "design" }), { ok: true, value: { title: "Sketch the flow", stage: "design" } });
  assert.equal(parseStepInput({ title: "", stage: "plan" }).ok, false);
  assert.equal(parseStepInput({ title: "x", stage: "party" }).ok, false);
  assert.equal(parseStepInput(null).ok, false);
});

test("step changes are partial and checked", () => {
  assert.deepEqual(parseStepInput({ done: true }, true), { ok: true, value: { done: true } });
  assert.equal(parseStepInput({ done: "yes" }, true).ok, false);
  assert.equal(parseStepInput({}, true).ok, false);
  assert.deepEqual(parseStepInput({ stage: "build" }, true), { ok: true, value: { stage: "build" } });
});

test("link input checks the address and guesses a missing type", () => {
  assert.deepEqual(parseLinkInput({ url: "https://github.com/team/app" }), {
    ok: true,
    value: { url: "https://github.com/team/app", kind: "repo", label: "" },
  });
  assert.deepEqual(parseLinkInput({ url: "https://github.com/team/app", kind: "doc", label: " Slides " }), {
    ok: true,
    value: { url: "https://github.com/team/app", kind: "doc", label: "Slides" },
  });
  assert.equal(parseLinkInput({ url: "javascript:alert(1)" }).ok, false);
  assert.equal(parseLinkInput({ url: "https://x.dev", kind: "video" }).ok, false);
  assert.deepEqual(parseLinkInput({ label: "Demo" }, true), { ok: true, value: { label: "Demo" } });
});

test("link type guess", () => {
  assert.equal(guessLinkKind("https://github.com/a/b"), "repo");
  assert.equal(guessLinkKind("https://gitlab.com/a/b"), "repo");
  assert.equal(guessLinkKind("https://www.linkedin.com/posts/abc"), "post");
  assert.equal(guessLinkKind("https://x.com/user/status/1"), "post");
  assert.equal(guessLinkKind("https://dev.to/user/my-hack"), "post");
  assert.equal(guessLinkKind("https://docs.google.com/presentation/d/1"), "doc");
  assert.equal(guessLinkKind("https://youtu.be/abc"), "doc");
  assert.equal(guessLinkKind("https://example.com/deck.pdf?dl=1"), "doc");
  assert.equal(guessLinkKind("https://notgithub.com/a"), "other");
  assert.equal(guessLinkKind("not a url"), "other");
});

test("link text prefers the label, else host and path", () => {
  assert.equal(linkText({ url: "https://github.com/a/b", label: "Repo" }), "Repo");
  assert.equal(linkText({ url: "https://www.github.com/a/b/", label: "" }), "github.com/a/b");
});

test("progress and starter steps", () => {
  assert.deepEqual(stepProgress(undefined), { done: 0, total: 0 });
  const stage = STAGES[0].id;
  const step = (done: boolean) => ({ id: "s", title: "t", stage, done, createdAt: "", doneAt: "" });
  assert.deepEqual(stepProgress([step(true), step(false), step(true)]), { done: 2, total: 3 });
  // Every stage gets starter steps, and they all pass validation.
  for (const s of STAGES) assert.ok(STARTER_STEPS.some((x) => x.stage === s.id), s.id);
  for (const s of STARTER_STEPS) assert.equal(parseStepInput(s).ok, true);
});

// Storage: run against a throwaway local file (no DATABASE_URL or Blob token in tests).
process.env.VERCEL_ENV = `test-${crypto.randomUUID()}`;
delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.BLOB_STORE_ID;
const db = await import("../src/lib/db.ts");
after(() => fs.rm(path.join(process.cwd(), ".data", `${process.env.VERCEL_ENV}-db.json`), { force: true }));

const newHackathon = async () => {
  const added = await db.addHackathon({
    name: "Steps test",
    url: `https://example.com/${crypto.randomUUID()}`,
    startAt: "",
    endAt: "2030-01-01T00:00:00.000Z",
    status: "not_submitted",
    remindEveryDays: 0,
    notes: "",
    source: "manual",
  });
  return added.hackathon.id;
};

test("steps: add, tick off, rename, delete", async () => {
  const id = await newHackathon();
  const added = await db.addSteps(id, [{ title: "Pick the idea", stage: "plan" }]);
  assert.ok("hackathon" in added);
  const step = added.hackathon.steps![0];
  assert.equal(step.done, false);

  const ticked = await db.updateStep(id, step.id, { done: true });
  assert.ok("hackathon" in ticked);
  assert.equal(ticked.hackathon.steps![0].done, true);
  assert.ok(ticked.hackathon.steps![0].doneAt);

  const renamed = await db.updateStep(id, step.id, { title: "Pick the problem", done: false });
  assert.ok("hackathon" in renamed);
  assert.equal(renamed.hackathon.steps![0].title, "Pick the problem");
  assert.equal(renamed.hackathon.steps![0].doneAt, "");

  const deleted = await db.deleteStep(id, step.id);
  assert.ok("hackathon" in deleted);
  assert.equal(deleted.hackathon.steps!.length, 0);
  assert.deepEqual(await db.deleteStep(id, step.id), { error: "Step not found. Someone may have deleted it.", status: 404 });
});

test("starter steps are added only once", async () => {
  const id = await newHackathon();
  const first = await db.addSteps(id, STARTER_STEPS, { onlyIfEmpty: true });
  assert.ok("hackathon" in first);
  assert.equal(first.hackathon.steps!.length, STARTER_STEPS.length);
  const second = await db.addSteps(id, STARTER_STEPS, { onlyIfEmpty: true });
  assert.deepEqual(second, { error: "This hackathon already has steps.", status: 409 });
});

test("links: add, refuse a duplicate, delete", async () => {
  const id = await newHackathon();
  const added = await db.addLink(id, { url: "https://github.com/team/app", kind: "repo", label: "" });
  assert.ok("hackathon" in added);
  const dup = await db.addLink(id, { url: "https://GitHub.com/team/app/", kind: "repo", label: "" });
  assert.equal("error" in dup && dup.status, 409);
  const link = added.hackathon.links![0];
  const relabeled = await db.updateLink(id, link.id, { label: "Main repo" });
  assert.ok("hackathon" in relabeled);
  assert.equal(relabeled.hackathon.links![0].label, "Main repo");
  const removed = await db.deleteLink(id, link.id);
  assert.ok("hackathon" in removed);
  assert.equal(removed.hackathon.links!.length, 0);
});

test("ticks sent at the same time all stick (local file storage)", async () => {
  const id = await newHackathon();
  const added = await db.addSteps(id, STARTER_STEPS);
  assert.ok("hackathon" in added);
  const ids = added.hackathon.steps!.map((s) => s.id).slice(0, 10);
  await Promise.all(ids.map((stepId) => db.updateStep(id, stepId, { done: true })));
  const saved = (await db.listHackathons()).find((h) => h.id === id)!;
  assert.equal(saved.steps!.filter((s) => s.done).length, 10);
});

test("unknown hackathon", async () => {
  assert.deepEqual(await db.addSteps("missing", [{ title: "x", stage: "plan" }]), { error: "Hackathon not found.", status: 404 });
});

test("editing details keeps steps and links", async () => {
  const id = await newHackathon();
  await db.addSteps(id, [{ title: "Keep me", stage: "build" }]);
  await db.addLink(id, { url: "https://github.com/keep/me", kind: "repo", label: "" });
  const edited = await db.updateHackathon(id, { name: "Renamed" });
  const h = "hackathon" in edited ? edited.hackathon : undefined;
  assert.ok(h);
  assert.equal(h.name, "Renamed");
  assert.equal(h.steps!.length, 1);
  assert.equal(h.links!.length, 1);
});
