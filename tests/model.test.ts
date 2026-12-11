import assert from "node:assert/strict";
import { test } from "node:test";
import { countdown, DAY_MS, mergeOrder, nextDue, sortByPosition, reminderText, startsInLabel, parseHackathonInput, phase, reminderDue, shortLeftLabel, sortByDeadline, summarize, timeLeftLabel, type Hackathon } from "../src/lib/model.ts";

const now = Date.parse("2026-12-01T12:00:00Z");
const iso = (offsetDays: number) => new Date(now + offsetDays * DAY_MS).toISOString();
const make = (over: Partial<Hackathon>): Hackathon => ({
  id: "x", name: "Test", url: "https://x.devpost.com", startAt: iso(-1), endAt: iso(10),
  status: "not_submitted", remindEveryDays: 3, notes: "", source: "manual",
  createdAt: iso(-1), updatedAt: iso(-1), lastRemindedAt: "", ...over,
});

test("phase", () => {
  assert.equal(phase(make({}), now), "live");
  assert.equal(phase(make({ startAt: iso(2) }), now), "upcoming");
  assert.equal(phase(make({ endAt: iso(-0.1) }), now), "ended");
  assert.equal(phase(make({ startAt: "" }), now), "live");
});

test("time left label", () => {
  assert.equal(timeLeftLabel(2 * DAY_MS + 5 * 3_600_000), "2 days 5h left");
  assert.equal(timeLeftLabel(1 * DAY_MS), "1 day left");
  assert.equal(timeLeftLabel(3 * 3_600_000), "3h left");
  assert.equal(timeLeftLabel(-1), "Ended");
});

test("summary counts ongoing, submitted, not submitted, missed", () => {
  const s = summarize([
    make({ id: "a" }),
    make({ id: "b", status: "submitted" }),
    make({ id: "c", startAt: iso(3), endAt: iso(9) }),
    make({ id: "d", endAt: iso(-2) }),
  ], now);
  assert.deepEqual(s, { total: 4, live: 2, upcoming: 1, submitted: 1, notSubmitted: 2, missed: 1 });
});

test("sort puts nearest open deadline first, ended last", () => {
  const out = sortByDeadline([make({ id: "far", endAt: iso(20) }), make({ id: "ended", endAt: iso(-1) }), make({ id: "near", endAt: iso(2) })], now);
  assert.deepEqual(out.map((h) => h.id), ["near", "far", "ended"]);
});

test("reminders follow the chosen interval", () => {
  assert.equal(reminderDue(make({ createdAt: iso(-1) }), now), false, "3-day interval, added 1 day ago");
  assert.equal(reminderDue(make({ createdAt: iso(-3) }), now), true, "3 days passed");
  assert.equal(reminderDue(make({ remindEveryDays: 7, lastRemindedAt: iso(-6.95) }), now), true, "cron jitter allowed");
  assert.equal(reminderDue(make({ remindEveryDays: 7, lastRemindedAt: iso(-5) }), now), false);
  assert.equal(reminderDue(make({ remindEveryDays: 1, lastRemindedAt: iso(-1) }), now), true);
  assert.equal(reminderDue(make({ status: "submitted", createdAt: iso(-9) }), now), false);
  assert.equal(reminderDue(make({ remindEveryDays: 0, createdAt: iso(-9) }), now), false);
  assert.equal(reminderDue(make({ endAt: iso(-1), createdAt: iso(-9) }), now), false);
});

test("daily reminder in the final 24 hours", () => {
  assert.equal(reminderDue(make({ remindEveryDays: 7, endAt: iso(0.5), lastRemindedAt: iso(-1) }), now), true);
  assert.equal(reminderDue(make({ remindEveryDays: 7, endAt: iso(0.5), lastRemindedAt: iso(-0.2) }), now), false);
});

test("input validation", () => {
  const ok = parseHackathonInput({ url: "https://a.devpost.com", name: " A ", endAt: iso(5), startAt: "", remindEveryDays: 2 });
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.value.name, "A");
  assert.equal(parseHackathonInput({ url: "javascript:alert(1)", name: "A", endAt: iso(5) }).ok, false);
  assert.equal(parseHackathonInput({ url: "https://a.com", name: "A", endAt: "" }).ok, false);
  assert.equal(parseHackathonInput({ url: "https://a.com", name: "A", endAt: iso(5), remindEveryDays: 5 }).ok, false);
  assert.equal(parseHackathonInput({ url: "https://a.com", name: "A", startAt: iso(6), endAt: iso(5) }).ok, false);
  const partial = parseHackathonInput({ status: "submitted" }, true);
  assert.ok(partial.ok);
  if (partial.ok) assert.deepEqual(partial.value, { status: "submitted" });
});

test("notes image must be an image id or empty", () => {
  const base = { url: "https://a.devpost.com", name: "A", endAt: iso(5) };
  const id = "0b6f1c1e-4f2a-4d8e-9c3b-2a1d5e6f7a8b";
  const none = parseHackathonInput(base);
  assert.ok(none.ok);
  if (none.ok) assert.equal(none.value.notesImage, "");
  const withImage = parseHackathonInput({ ...base, notesImage: id });
  assert.ok(withImage.ok);
  if (withImage.ok) assert.equal(withImage.value.notesImage, id);
  assert.equal(parseHackathonInput({ ...base, notesImage: "../db" }).ok, false);
  assert.equal(parseHackathonInput({ ...base, notesImage: 42 }).ok, false);
  const cleared = parseHackathonInput({ notesImage: "" }, true);
  assert.ok(cleared.ok);
  if (cleared.ok) assert.deepEqual(cleared.value, { notesImage: "" });
  const untouched = parseHackathonInput({ notes: "x" }, true);
  assert.ok(untouched.ok);
  if (untouched.ok) assert.equal("notesImage" in untouched.value, false);
});

test("short time left label", () => {
  assert.equal(shortLeftLabel(2 * DAY_MS + 5 * 3_600_000), "2d 5h");
  assert.equal(shortLeftLabel(3 * DAY_MS), "3d");
  assert.equal(shortLeftLabel(5 * 3_600_000), "5h");
  assert.equal(shortLeftLabel(20 * 60_000), "<1h");
  assert.equal(shortLeftLabel(0), "Ended");
});

test("next due skips submitted and ended hackathons", () => {
  const list = [
    make({ id: "ended", endAt: iso(-1) }),
    make({ id: "done", endAt: iso(1), status: "submitted" }),
    make({ id: "far", endAt: iso(9) }),
    make({ id: "near", endAt: iso(2) }),
  ];
  assert.equal(nextDue(list, now)?.id, "near");
  assert.equal(nextDue([make({ status: "submitted" })], now), undefined);
});

test("countdown targets the start until the hackathon begins, then the deadline", () => {
  const upcoming = make({ startAt: iso(1), endAt: iso(2.5) });
  assert.deepEqual(countdown(upcoming, now), { to: "start", ms: DAY_MS });
  assert.deepEqual(countdown(upcoming, now + 1.5 * DAY_MS), { to: "end", ms: DAY_MS });
  assert.equal(countdown(make({}), now).to, "end");
  assert.equal(startsInLabel(DAY_MS + 3 * 3_600_000), "1 day 3h");
  assert.equal(startsInLabel(20 * 60_000), "less than 1 hour");
  assert.match(reminderText(upcoming, now).title, /starts in 1 day/);
});

test("registration deadline is optional and must be before the end", () => {
  const base = { url: "https://a.devfolio.co", name: "A", startAt: iso(2), endAt: iso(4) };
  const none = parseHackathonInput(base);
  assert.ok(none.ok);
  if (none.ok) assert.equal(none.value.registerBy, "");
  const set = parseHackathonInput({ ...base, registerBy: iso(1) });
  assert.ok(set.ok);
  if (set.ok) assert.equal(set.value.registerBy, iso(1));
  assert.equal(parseHackathonInput({ ...base, registerBy: iso(5) }).ok, false);
  assert.equal(parseHackathonInput({ ...base, registerBy: "soon" }).ok, false);
});

test("dragged order: unplaced open first by deadline, then by position, ended last", () => {
  const out = sortByPosition([
    make({ id: "placed-1", endAt: iso(2), position: 1 }),
    make({ id: "ended", endAt: iso(-1), position: 0 }),
    make({ id: "new-far", endAt: iso(9) }),
    make({ id: "placed-0", endAt: iso(20), position: 0 }),
    make({ id: "new-near", endAt: iso(3) }),
  ], now);
  assert.deepEqual(out.map((h) => h.id), ["new-near", "new-far", "placed-0", "placed-1", "ended"]);
});

test("a reordered filtered subset keeps its slots in the full order", () => {
  assert.deepEqual(mergeOrder(["a", "b", "c", "d", "e"], ["d", "b"]), ["a", "d", "c", "b", "e"]);
  assert.deepEqual(mergeOrder(["a", "b", "c"], ["c", "a", "b"]), ["c", "a", "b"]);
});
