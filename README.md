# Hacktrack

A shared hackathon tracker built with Next.js 16. A site password is optional.

## What it does

- **Add** (`/`): paste a hackathon link, set when it starts and ends, pick a reminder interval. Auto-fill reads the link: first from the saved Devpost/WeMakeDevs/… listings, then from the page itself, and with an AI service set up in Settings (Claude, ChatGPT, Gemini, Azure OpenAI, Amazon Bedrock, Vercel AI Gateway, or any OpenAI-compatible API such as Groq, OpenRouter, DeepSeek or Mistral), the AI reads the page and fills the name, start, deadline and a short summary. The page also shows how many hackathons are ongoing, submitted, not submitted and missed.
- **Timeline** (`/timeline`): one bar per hackathon, stacked with the nearest deadline first. Each bar's length is the time left. Mark submitted, change the reminder interval, edit or delete from each row.
- **Team and "You are"**: the team list lives in Settings. Each person picks their own name from it under **You are** in the top bar; every change they make then carries that name. Assignees, step owners, captains and prize-track owners are picked from the same list. Renaming someone renames them everywhere. It is not a login: anyone can pick any name.
- **Hackathon page** (`/hackathons/<id>`): opened from **Steps & tickets** on a timeline card.
  - **Captain**: one person who answers for the hackathon's check-ins and submission.
  - **Check-ins**: while it runs, a short update: on track, at risk or off track, what is blocking, and what help is needed. One is expected every 24 hours (every 72 hours for events longer than a week). The page and the timeline show **Check-in due** after one interval and **Update missing** after one and a half.
  - **Submission plan**: where the submission is (not started, draft saved, submitted, approved and visible, final check done), kept in step with **Mark submitted**; a flag for a placeholder video; five checkpoints placed across the event window (idea locked, one path working end to end, write-up started, early draft submitted, demo video two hours before the end); the rules (judging criteria with weights and where the project shows each one, who can enter, earlier-work policy, video limit, how many prize tracks are allowed, whose account submits); and prizes and sponsor tracks with the ones the team goes for, an owner each, a warning over the allowed count, and **Make tickets** for a track's requirements. **Read the rules** (with an AI service set up) fills empty fields and missing tracks from the hackathon page. **Add submission checklist** adds the usual disqualifying mistakes to the Submission stage, drawn from the rules and tracks.
  - **Workflow**: steps in four stages (Planning, Design, Build, Submission), each with an optional owner. Start from 12 suggested steps or add your own, tick them off, rename or delete them. Drag a step by its handle to reorder it or move it to another stage; the pencil can also move it.
  - **Tickets**: the project's to-do items, on a board with To do, In progress and Done. A ticket has a title, optional details, priority, due date and an assignee; leave the assignee empty and anyone can take it. **Take it** and **Let go** use the name picked under "You are". Tickets are numbered #1, #2, … per hackathon, and a number is never reused. Open tickets have Reddit-style up and down arrows, one vote per device: a net score of +3 moves a ticket up one priority level (Low → Normal → High) and −3 moves it down, then its votes start again. Within a priority, overdue and nearly due tickets come first, then higher scores. Voters are named on the ticket. Setting the priority by hand clears the votes. A ticket in progress with no change for 24 hours (48 hours on events longer than a week) is marked **Stale**.
  - **Links**: grouped as code repositories, posts, submission documents and other. The type is guessed from the address (GitHub is a repository, LinkedIn a post, Google Docs a document); the address, type and name can be edited later. **Check links** opens each one without signing in, as a judge would, and marks private, missing or broken ones.
  - **Results and retro** (after the deadline or once submitted): the result (waiting, no prize, finalist, won) with placement and prize; for a win, the prize money: who receives and splits it, how far the claim got (announced, claim email, forms sent, paid) with dates, and each person's share and whether it was passed on. Status only: no bank, tax or card details. A retro (what went well, what to change) with up to three action items, each with a person and a date; they become tickets and show on the other hackathons' pages until done.
  - **Activity**: who changed what and when, with old and new values. A deleted step, ticket, link, check-in or prize track can be put back from here.
- **Tasks** (`/tasks`): everything still to do across hackathons, grouped by hackathon. Filter by hackathon, by person (everyone, nobody yet, me, or a name) and by status; workflow steps left can be shown or hidden. The filters stay in the address, so a filtered view can be shared as a link. **Who has what** shows each person's tickets in progress (more than 3 at once is flagged) and hackathons of theirs whose deadlines fall within 48 hours of each other.
- **Found** (`/found`): open hackathons found automatically on WeMakeDevs, Devpost, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons. New ones are marked; Track adds one to the timeline.
- **Settings** (`/settings`): the team list, a Discord webhook for the daily digest, push notifications per device, the AI service for auto-fill (with a **Test** button), sign out.

Everyone who opens the site (and signs in, when a password is set) sees and edits the same list, steps, tickets and links. The name each device picks is not a login: anyone can pick any name.

## Reminders

No scheduled job runs at the moment, so reminders are not sent automatically. The Found list refreshes when someone opens it. To turn reminders back on, set `CRON_SECRET` and have a scheduler call `/api/cron/daily` once a day with `Authorization: Bearer <CRON_SECRET>`. Each call sends web push notifications:

- every 1, 2, 3 or 7 days per hackathon (or off), until it is marked submitted;
- daily during the last 24 hours before the deadline;
- once when new hackathons appear on the source sites;
- when a running hackathon's check-in is missing;
- 14, 30 and 60 days after a prize was announced, until it is marked paid.

With a Discord webhook saved in Settings, the same job posts a digest to the channel when something needs someone: missing check-ins, teams at risk, late checkpoints, deadlines within two days with open tickets, stale tickets and unpaid prizes. **Send test** in Settings posts it right away.

With email set up (see below), the same job emails everyone on the team list who has an email address: deadlines 7, 2 and 1 days ahead, starts and registration closes within a day, missing check-ins and tickets due within a day. **Send a test email** in Settings sends it right away.

On iPhone/iPad, add the site to the Home Screen first, then turn on notifications from the installed app.

## Google Calendar

Each hackathon becomes up to three events on one shared Google Calendar: the submission deadline (with alarms 1 day and 2 hours before), the event window, and the registration close. Adding, editing or deleting a hackathon updates the calendar right after it is saved; marking it submitted turns the deadline into a "Submitted" record without alarms. The daily job also re-syncs everything, which repairs any sync that failed. A Google service account writes the events, so nobody signs in.

1. In [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Calendar API**.
2. Under IAM & Admin → Service accounts, create one (e.g. `hacktrack-calendar`), open it → Keys → Add key → JSON. Keep the downloaded file private.
3. In Google Calendar, create a calendar (e.g. "Hacktrack"). In its settings → Share with specific people, add the service account's email with **Make changes to events**. Share it with the team the same way.
4. Copy the **Calendar ID** from the calendar's settings (Integrate calendar).
5. In Vercel, add `GOOGLE_CALENDAR_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` (the whole JSON file's contents) for Production, redeploy, then press **Sync calendar now** in Settings.

## Configuration

| Variable | Purpose |
| --- | --- |
| `SITE_PASSWORD` | Optional shared password for the site. Changing it signs everyone out. When unset, there is no sign-in and anyone who can reach the site can see and edit everything. |
| `DATABASE_URL` | Postgres connection URL. Required in production. `render.yaml` sets it from the Render database. |
| `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob credentials for importing legacy data and for environments without a Postgres URL. |
| `CRON_SECRET` | Optional. Authenticates calls to `/api/cron/daily`. Without it, the route refuses every call. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push keys (`npx web-push generate-vapid-keys`). |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` (or `GOOGLE_GENERATIVE_AI_API_KEY`), `AI_GATEWAY_API_KEY` | Optional. An AI key for auto-fill and Read the rules; the first one found is used. A service saved in Settings takes priority. |
| `AI_PROVIDER`, `AI_MODEL`, `AI_ENDPOINT`, `AI_API_KEY` | Optional. Pick a service by environment: `anthropic`, `openai`, `google`, `azure` (with `AZURE_API_KEY`, `AZURE_RESOURCE_NAME` and the deployment in `AI_MODEL`), `bedrock` (with `AWS_BEARER_TOKEN_BEDROCK`, or `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, plus `AWS_REGION`), `gateway`, or `compatible` (base URL in `AI_ENDPOINT`, key in `AI_API_KEY`). |
| `GOOGLE_CALENDAR_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON` | Optional. Google Calendar sync (see above). |
| `RESEND_API_KEY` | Optional. Turns on reminder emails. Install Resend from the Vercel Marketplace, or create a key at resend.com. |
| `EMAIL_FROM` | Optional. Sender, e.g. `Hacktrack <reminders@your-domain>`, on a domain verified in Resend. Without it, Resend's test sender is used, which only delivers to the Resend account's own address. |
| `APP_URL` | Optional. Site address used in email and calendar links. Defaults to the Vercel production domain. |

Change the password:

```sh
vercel env rm SITE_PASSWORD production
vercel env add SITE_PASSWORD production --sensitive
vercel --prod
```

`GET /api/health` reports whether storage, password, push, calendar and email are configured, without any data.

## Import existing data

Pause writes to the source environment, including the daily cron and background Found refresh.
Run the import with a private env file that contains the source `BLOB_READ_WRITE_TOKEN` and the destination `DATABASE_URL`:

```sh
node --env-file=.env.migration scripts/migrate-blob-to-postgres.ts production
```

The import creates the document table, copies and verifies both documents in one transaction, and leaves the Blob originals available as a backup of the data at cutover. Re-running the import verifies identical rows and refuses to overwrite different rows.

## Run locally

Requires Node.js 22.18+. Put test values for the variables above in `.env.local`. Without database or Blob credentials, data is saved in `.data/`. Set `HACKTRACK_TEST_DATABASE_URL` to a disposable Postgres database to include the concurrent-write integration test.

```sh
npm install
npm run dev     # http://localhost:3100
npm test        # unit tests for dates, counts and reminder timing
npm run lint && npm run typecheck && npm run build
```

## Code

- `src/proxy.ts`: password gate for every page and API except login, cron, health and static files. Off when `SITE_PASSWORD` is unset.
- `src/lib/model.ts`: hackathon type, validation, phases, counts and reminder timing.
- `src/lib/workflow.ts`: workflow steps, stages, starter steps, saved links and link type guessing.
- `src/lib/tickets.ts`: tickets, statuses, priorities, votes, sorting (priority, urgency, votes), staleness and counts.
- `src/lib/team.ts`, `src/lib/actor.ts`, `src/components/team.tsx`: the team list, the "You are" picker and who sent a request (`x-hacktrack-member` and `x-hacktrack-device` headers).
- `src/lib/history.ts`: change history per hackathon (one `history-<id>` document each), diffing and grouping.
- `src/lib/checkins.ts`, `src/lib/rules.ts`, `src/lib/results.ts`, `src/lib/load.ts`: check-ins, rules, checkpoints and prize tracks, results and payouts, and workload.
- `src/lib/digest.ts`, `src/lib/link-check.ts`, `src/lib/rules-extract.ts`: the Discord digest, the link check and reading the rules with the AI service.
- `src/components/workspace.tsx`, `src/app/(app)/hackathons/[id]/page.tsx`: the hackathon page.
- `src/components/tickets.tsx`: ticket card and ticket form.
- `src/components/checkins-panel.tsx`, `plan-panel.tsx`, `results-panel.tsx`, `activity-panel.tsx`, `link-health.tsx`, `team-settings.tsx`: the hackathon page's panels and the Settings team and Discord cards.
- `src/components/tasks-view.tsx`, `src/app/(app)/tasks/page.tsx`: the Tasks page.
- `src/lib/storage.ts`, `src/lib/db.ts`: shared JSON documents in Postgres with revision-checked writes.
- `src/lib/enrich.ts`: link auto-fill (saved listings, page metadata, AI).
- `src/lib/ai-providers.ts`, `src/lib/ai.ts`: the AI services. Claude goes through Anthropic's SDK; the others through the AI SDK.
- `src/lib/discovery.ts`, `src/lib/catalog*.ts`, `src/lib/wemakedevs.ts`: source scrapers and the Found list.
- `src/lib/push.ts`, `public/sw.js`: web push reminders.
