# Hacktrack

Hacktrack is a shared hackathon deadline tracker behind one site password. Its job: remember which hackathons are running, how much time is left on each, and which ones have been submitted.

## Core workflow

1. Paste a hackathon link, set its start and end (submission deadline), and pick a reminder interval (every 1, 2, 3 or 7 days, or off). Auto-fill reads the link from saved listings, the page, or Claude when a key is set.
2. The timeline stacks one horizontal bar per hackathon, nearest deadline first. Bar length is time left.
3. Mark each hackathon submitted when done. The summary counts ongoing, submitted, not submitted and missed.
4. Push reminders arrive on the chosen interval and daily in the final 24 hours.
5. New hackathons from WeMakeDevs, Devpost, Devfolio, Unstop, MLH, ETHGlobal and All Hackathons appear in Found automatically; one click tracks them.

## Views

- **Add** (`/`): summary counts and the add form.
- **Timeline** (`/timeline`): stacked countdown bars with filters (Open, Live now, Not submitted, Submitted, Ended, All).
- **Found** (`/found`): auto-found open hackathons, filter by source, search, New badges.
- **Settings** (`/settings`): notifications per device, Claude API key, sign out.

## Data

All visitors share one list stored in a private Vercel Blob store. A daily Vercel cron refreshes Found and sends reminders. A native app for notifications is planned later.
