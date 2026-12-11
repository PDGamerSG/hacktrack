import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { test } from "node:test";
import { emailConfig, recipients, reminderEmail, reminderItems } from "../src/lib/email.ts";
import { calendarConfig, eventId, eventsFor, signedAssertion, syncHackathon } from "../src/lib/gcal.ts";
import type { Hackathon } from "../src/lib/model.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-12T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const hack = (over: Partial<Hackathon> = {}): Hackathon => ({
  id: "83cf0515-bbc0-45fb-826d-83480f1c9c0f",
  name: "Jam",
  url: "https://jam.devpost.com",
  startAt: iso(NOW - DAY),
  endAt: iso(NOW + 2 * DAY),
  registerBy: "",
  notes: "",
  remindEveryDays: 1,
  status: "not_submitted",
  source: "manual",
  createdAt: iso(NOW - 2 * DAY),
  updatedAt: iso(NOW - 2 * DAY),
  lastRemindedAt: "",
  ...over,
});

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const account = { client_email: "hacktrack@demo.iam.gserviceaccount.com", private_key: pem };

/* ---------- Google Calendar ---------- */

test("calendar: off without both settings, reads the key file, fixes escaped newlines", () => {
  assert.equal(calendarConfig({}), null);
  assert.equal(calendarConfig({ GOOGLE_CALENDAR_ID: "x@group.calendar.google.com" }), null);
  assert.equal(calendarConfig({ GOOGLE_CALENDAR_ID: "x", GOOGLE_SERVICE_ACCOUNT_JSON: "not json" }), null);
  const json = JSON.stringify({ ...account, private_key: pem.replace(/\n/g, "\\n") });
  const config = calendarConfig({ GOOGLE_CALENDAR_ID: " x@group.calendar.google.com ", GOOGLE_SERVICE_ACCOUNT_JSON: json });
  assert.equal(config?.calendarId, "x@group.calendar.google.com");
  assert.equal(config?.account.private_key, pem);
});

test("calendar: the sign-in request is a valid RS256 token for the events scope", () => {
  const [header, claims, signature] = signedAssertion(account, NOW).split(".");
  assert.ok(createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, "base64url")));
  const body = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(body.iss, account.client_email);
  assert.equal(body.scope, "https://www.googleapis.com/auth/calendar.events");
  assert.equal(body.exp - body.iat, 3600);
});

test("calendar: event ids use only the characters Google allows, one per kind", () => {
  const ids = (["deadline", "window", "registration"] as const).map((k) => eventId(hack().id, k));
  for (const id of ids) assert.match(id, /^[a-v0-9]{5,1024}$/);
  assert.equal(new Set(ids).size, 3);
});

test("calendar: deadline, window and registration events; submitted drops alarms and registration", () => {
  const h = hack({ registerBy: iso(NOW + DAY), notes: "Bring snacks" });
  const events = eventsFor(h, "https://hack.example");
  assert.deepEqual(Object.keys(events).sort(), ["deadline", "registration", "window"]);
  assert.equal(events.deadline!.end.dateTime, h.endAt);
  assert.match(events.deadline!.summary, /Deadline: Jam/);
  assert.match(events.deadline!.description, /Bring snacks[\s\S]*https:\/\/hack\.example\/hackathons\//);
  assert.equal(events.window!.start.dateTime, h.startAt);
  assert.equal(events.window!.transparency, "transparent");
  const done = eventsFor({ ...h, status: "submitted" });
  assert.deepEqual(Object.keys(done).sort(), ["deadline", "window"]);
  assert.match(done.deadline!.summary, /Submitted/);
  assert.deepEqual(done.deadline!.reminders.overrides, []);
  assert.deepEqual(Object.keys(eventsFor({ ...h, startAt: "" })).sort(), ["deadline", "registration"]);
});

test("calendar: sync updates, creates when missing, and deletes events that should not exist", async () => {
  const calls: string[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    const u = String(url);
    if (u.includes("oauth2")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    calls.push(`${init.method} ${u.split("/events")[1] || "/"}`);
    if (init.method === "PUT" && u.endsWith("1")) return new Response("{}", { status: 404 }); // window event not there yet
    if (init.method === "DELETE") return new Response("", { status: 410 });
    return new Response("{}");
  }) as typeof fetch;
  const realFetch = globalThis.fetch;
  globalThis.fetch = fake; // the token request goes through the global fetch
  try {
    await syncHackathon(hack(), { calendarId: "c", account }, fake);
  } finally {
    globalThis.fetch = realFetch;
  }
  const id = eventId(hack().id, "deadline").slice(0, -1);
  assert.deepEqual(calls, [`PUT /${id}0`, `PUT /${id}1`, "POST /", `DELETE /${id}2`]);
  assert.deepEqual(await syncHackathon(hack(), null), { skipped: true });
});

/* ---------- Email ---------- */

test("email: off without a key; the default sender is Resend's test address", () => {
  assert.equal(emailConfig({}), null);
  assert.deepEqual(emailConfig({ RESEND_API_KEY: "k" }), { apiKey: "k", from: "Hacktrack <onboarding@resend.dev>" });
  assert.equal(emailConfig({ RESEND_API_KEY: "k", EMAIL_FROM: "Team <hi@x.dev>" })?.from, "Team <hi@x.dev>");
  assert.deepEqual(recipients([{ id: "1", name: "A", createdAt: "", email: "A@x.dev" }, { id: "2", name: "B", createdAt: "" }, { id: "3", name: "C", createdAt: "", email: "a@x.dev" }]), ["a@x.dev"]);
});

test("email: each milestone is mentioned on one day only", () => {
  const at = (endInHours: number, over: Partial<Hackathon> = {}) => reminderItems([hack({ endAt: iso(NOW + endInHours * HOUR), ...over })], NOW).map((i) => i.text);
  assert.match(at(20)[0], /deadline in 20 hours/);
  assert.match(at(40)[0], /deadline in 40 hours/);
  assert.match(at(6.5 * 24)[0], /deadline in 7 days/);
  assert.deepEqual(at(4 * 24), []);
  assert.deepEqual(at(20, { status: "submitted" }), []);
  assert.deepEqual(at(20, { remindEveryDays: 0 }), []);
  // Starts tomorrow; registration closes in two days.
  const soon = reminderItems([hack({ startAt: iso(NOW + 10 * HOUR), endAt: iso(NOW + 10 * DAY), registerBy: iso(NOW + 30 * HOUR) })], NOW).map((i) => i.text);
  assert.deepEqual(soon, ["Starts in 10 hours.", "Registration closes in 30 hours. Register if you have not."]);
});

test("email: missing check-ins and tickets due within a day are listed", () => {
  const h = hack({
    captain: "Sam",
    startAt: iso(NOW - 3 * DAY),
    endAt: iso(NOW + 4 * DAY),
    tickets: [
      { id: "t", number: 3, title: "Record demo", status: "todo", assignee: "", dueAt: iso(NOW + 5 * HOUR), createdAt: iso(NOW - DAY), updatedAt: iso(NOW - DAY), description: "", priority: "high", createdBy: "", votes: {} },
    ] as unknown as Hackathon["tickets"],
  });
  const texts = reminderItems([h], NOW).map((i) => i.text);
  assert.ok(texts.some((t) => /No check-in for a while\. Sam/.test(t)));
  assert.ok(texts.some((t) => /Ticket #3 “Record demo” is due in 5 hours \(nobody on it\)/.test(t)));
});

test("email: grouped by hackathon, links to Hacktrack, HTML is escaped", () => {
  const a = hack({ name: "<b>Jam</b>" });
  const b = hack({ id: "2", name: "Sprint" });
  const mail = reminderEmail(
    [
      { hackathon: a, at: 1, text: "Deadline soon." },
      { hackathon: b, at: 2, text: "Starts soon." },
      { hackathon: a, at: 3, text: "Ticket due." },
    ],
    "https://hack.example",
  );
  assert.equal(mail.subject, "Hacktrack: <b>Jam</b> and 1 more coming up");
  assert.match(mail.text, /- Deadline soon\.\n- Ticket due\.\nhttps:\/\/hack\.example\/hackathons\//);
  assert.ok(mail.html.includes("&lt;b&gt;Jam&lt;/b&gt;"));
  assert.ok(!mail.html.includes("<b>Jam</b>"));
});
