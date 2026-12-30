# Hacktrack

Hacktrack is a shared hackathon deadline tracker, optionally behind one site password. Its job: remember which hackathons are running, how much time is left on each, what work is left on each and who owns it, and which ones have been submitted and paid out. Every change carries the name of the person who made it.

## Core workflow

1. Paste a hackathon link, set its start and end (submission deadline), and pick a reminder interval (every 1, 2, 3 or 7 days, or off). Auto-fill reads the link from saved listings, the page, or an AI service (Claude, ChatGPT, Gemini, Azure, Bedrock and others) when one is set up.
2. The timeline stacks one horizontal bar per hackathon, nearest deadline first. Bar length is time left.
3. Each person picks their name from the team list ("You are"). Each hackathon gets a captain.
4. Open a hackathon to plan the work: the rules and judging criteria, prize tracks and checkpoints; steps for planning, design, build and submission, each with an owner; tickets that anyone on the team can take, and that the team votes up or down to change their priority; and its repository, posts and submission documents.
5. While it runs, the team posts short check-ins (health, blockers, help needed). A missing check-in is flagged on the page, the timeline, a push reminder and the Discord digest.
6. The Tasks view shows what is left everywhere: open tickets and unfinished steps, by hackathon and by person, with stale tickets, overloaded people and colliding deadlines flagged.
7. After the deadline: the result, the prize claim until everyone is paid, and a retro whose action items come back at the next hackathon.
8. Mark each hackathon submitted when done. The summary counts ongoing, submitted, not submitted and missed.
9. Push reminders arrive on the chosen interval and daily in the final 24 hours.
10. New hackathons from WeMakeDevs, Devpost, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons appear in Found automatically; one click tracks them.

## Views

- **Add** (`/`): summary counts and the add form.
- **Timeline** (`/timeline`): stacked countdown bars with filters (Open, Live now, Not submitted, Submitted, Ended, All).
- **Hackathon** (`/hackathons/<id>`): captain, check-ins, submission plan (stage, checkpoints, rules, prize tracks), workflow steps by stage (drag to reorder), a ticket board, saved links with a link check, results and retro, and the activity history with undo for deletions.
- **Tasks** (`/tasks`): open tickets and steps left, filtered by hackathon, person and status, with each person's load.
- **Found** (`/found`): auto-found open hackathons, filter by source, search, New badges.
- **Settings** (`/settings`): the team list, Discord digest, notifications per device, AI service, sign out.

## Data

All visitors share one list stored in a Postgres database. Each hackathon's change history is kept in its own document. Found refreshes when someone opens it. Automatic reminders are off because no scheduled job runs. A native app for notifications is planned later.
