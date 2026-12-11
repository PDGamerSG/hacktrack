/** Who has how much on: in-progress tickets, and hackathons whose last two days collide. */
import { workStart } from "./checkins.ts";
import { DAY_MS, phase, type Hackathon } from "./model.ts";
import { samePerson, type Ticket } from "./tickets.ts";

/** More than this many tickets in progress at once and the person is spread too thin. */
export const DOING_LIMIT = 3;
/** The crunch: the last 48 hours before a deadline. */
const CRUNCH = 2 * DAY_MS;

export const hackathonDays = (h: Hackathon) => (Date.parse(h.endAt) - workStart(h)) / DAY_MS;

export interface PersonLoad {
  name: string;
  doing: number;
  open: number;
  /** Pairs of this person's hackathons whose final 48 hours overlap. */
  clashes: [Hackathon, Hackathon][];
}

/** A person is on a hackathon if they are its captain, or own an open ticket or step in it. */
function involved(h: Hackathon, name: string) {
  return (
    (h.captain && samePerson(h.captain, name)) ||
    (h.tickets ?? []).some((t) => t.status !== "done" && samePerson(t.assignee, name)) ||
    (h.steps ?? []).some((s) => !s.done && s.owner && samePerson(s.owner, name))
  );
}

export function teamLoad(hackathons: Hackathon[], names: string[], now = Date.now()): PersonLoad[] {
  const active = hackathons.filter((h) => phase(h, now) !== "ended" && h.status !== "submitted");
  return names.map((name) => {
    const mine: Ticket[] = active.flatMap((h) => (h.tickets ?? []).filter((t) => t.status !== "done" && samePerson(t.assignee, name)));
    const on = active.filter((h) => involved(h, name)).sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt));
    const clashes: [Hackathon, Hackathon][] = [];
    for (let i = 0; i < on.length; i++)
      for (let j = i + 1; j < on.length; j++)
        if (Math.abs(Date.parse(on[i].endAt) - Date.parse(on[j].endAt)) < CRUNCH) clashes.push([on[i], on[j]]);
    return { name, doing: mine.filter((t) => t.status === "doing").length, open: mine.length, clashes };
  });
}
