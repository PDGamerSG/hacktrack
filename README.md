# Hacktrack

A shared, password-protected hackathon tracker built with Next.js 16.

## What it does

- **Add** (`/`): paste a hackathon link, set when it starts and ends, pick a reminder interval. Auto-fill reads the link: first from the saved Devpost/WeMakeDevs/… listings, then from the page itself, and with a Claude API key, Claude reads the page and fills the name, start, deadline and a short summary. The page also shows how many hackathons are ongoing, submitted, not submitted and missed.
- **Timeline** (`/timeline`): one bar per hackathon, stacked with the nearest deadline first. Each bar's length is the time left. Mark submitted, change the reminder interval, edit or delete from each row.
- **Found** (`/found`): open hackathons found automatically on WeMakeDevs, Devpost, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons. New ones are marked; Track adds one to the timeline.
- **Settings** (`/settings`): turn on push notifications per device, save a Claude API key, sign out.

Everyone who signs in with the shared password sees and edits the same list.

## Reminders

A Vercel cron job (`/api/cron/daily`, 03:30 UTC) refreshes the Found list and sends web push notifications:

- every 1, 2, 3 or 7 days per hackathon (or off), until it is marked submitted;
- daily during the last 24 hours before the deadline;
- once when new hackathons appear on the source sites.

On iPhone/iPad, add the site to the Home Screen first, then turn on notifications from the installed app.

## Configuration

| Variable | Purpose |
| --- | --- |
| `SITE_PASSWORD` | Shared password for the site. Changing it signs everyone out. |
| `DATABASE_URL` | Pooled Neon Postgres connection URL. Required for Vercel production. |
| `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob credentials for importing legacy data and for environments without a Postgres URL. |
| `CRON_SECRET` | Authenticates Vercel Cron calls. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push keys (`npx web-push generate-vapid-keys`). |
| `ANTHROPIC_API_KEY` | Optional. Claude key for auto-fill. A key saved in Settings takes priority. |

Change the password:

```sh
vercel env rm SITE_PASSWORD production
vercel env add SITE_PASSWORD production --sensitive
vercel --prod
```

`GET /api/health` reports whether storage, password and push are configured, without any data.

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

- `src/proxy.ts`: password gate for every page and API except login, cron, health and static files.
- `src/lib/model.ts`: hackathon type, validation, phases, counts and reminder timing.
- `src/lib/storage.ts`, `src/lib/db.ts`: shared JSON documents in Postgres with revision-checked writes.
- `src/lib/enrich.ts`: link auto-fill (saved listings, page metadata, Claude).
- `src/lib/discovery.ts`, `src/lib/catalog*.ts`, `src/lib/wemakedevs.ts`: source scrapers and the Found list.
- `src/lib/push.ts`, `public/sw.js`: web push reminders.
