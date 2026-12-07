# Hacktrack design context

This file summarizes the current project context in `design.json`. Implementation source: `src/app/globals.css`; durable decisions: `docs/design.md` and `docs/ui-direction.md`.

## Product

A personal hackathon workspace for projects, checklists, confirmed deadlines, discovery, submission history, calendar export, and local backups. Next.js 16, React 19, and TypeScript. Personal data stays in this browser; public hackathon feeds supply Discover and the dedicated WeMakeDevs catalog. Optional Devpost and Devfolio public profiles supply verified project-to-event associations for the local submission ledger.

## Approved direction

The user requested a bolder, more distinctive application informed by real internet references. Linear, Todoist, and Raycast informed hierarchy, task readability, navigation, and keyboard search. No third-party visual assets are shipped.

Use a deep-plum focus panel containing the next actionable project, surrounded by quiet light or dark surfaces. Use violet for actions, orange for urgency, and green for completion. Let real work and dates lead the page.

## Tokens and components

- Action: `--accent-fill: light-dark(#6946da, #7951c5)`.
- Focus panel: `--focus-surface: light-dark(#30234e, #35264e)`.
- Canvas: `--canvas: light-dark(#f7f8fb, #131218)`.
- Text: `--ink: light-dark(#262433, #f2eff8)` and `--muted: light-dark(#6c6878, #b9b2c6)`.
- Typography: DM Sans Variable for the interface, Manrope Variable for headings.
- Main heading: 30–34px desktop, 29px mobile. Project title: 17–19px. Mobile form inputs: 16px.
- Reuse `ui.tsx`, `workspace-search.tsx`, and `hackathon-card.tsx`.
- Controls use 8px corners, project cards 12px, focus panel 14px.

## Behavior and responsive rules

Use readable type instead of shrinking content to fit. At 900px and below use the navigation drawer; at 700px and below use expanding header search, single-column project cards, and 44px primary touch controls. Keep light, dark, and system themes consistent. Preserve labels, keyboard focus, reduced motion, and loading/empty/error states.

Hackathon status filters live in the URL. Workspace search supports Cmd/Ctrl+K, arrow keys, Enter, Escape, clear, and pointer selection. Use actual stored dates; unconfirmed deadlines remain empty.

Discover extends the existing system with readable event rows, two geographic sections, and a source website directory. Its filters persist in the URL; international events require an explicit online format. Source follows, saved catalogs, and unread updates persist separately from workspace projects. Keep event dates and registration deadlines distinct from submission deadlines.

Submissions reuse the existing page headings, panels, filters, and shared modal. Keep history and connected profiles in separate tabs; expose provider, provenance, outcome, date, and links in each record. On phones, stack actions below the record instead of compressing the copy. Failed public-profile checks retain the account and saved history with a visible retry action. See `docs/submissions.md` for provider scope and persistence.
