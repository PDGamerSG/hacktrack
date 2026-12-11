/** A hackathon's own work: workflow steps by stage, and saved links (repo, posts, submission documents). */
import { safeUrl } from "./catalog.ts";

export const STAGES = [
  { id: "plan", label: "Planning", hint: "Rules, idea, scope and roles" },
  { id: "design", label: "Design", hint: "User flow, screens and architecture" },
  { id: "build", label: "Build", hint: "Prototype, core feature and demo" },
  { id: "submit", label: "Submission", hint: "Video, write-up and the submit button" },
] as const;
export type StageId = (typeof STAGES)[number]["id"];

export interface Step {
  id: string;
  title: string;
  stage: StageId;
  done: boolean;
  createdAt: string;
  /** When it was ticked off. Empty while open. */
  doneAt: string;
  /** Team member who answers for it. Missing or empty: nobody yet. */
  owner?: string;
}

export const LINK_KINDS = [
  { id: "repo", label: "Code repository", plural: "Code repositories" },
  { id: "post", label: "Post", plural: "Posts" },
  { id: "doc", label: "Submission document", plural: "Submission documents" },
  { id: "other", label: "Other link", plural: "Other links" },
] as const;
export type LinkKind = (typeof LINK_KINDS)[number]["id"];

export interface HackathonLink {
  id: string;
  kind: LinkKind;
  url: string;
  /** Optional name shown instead of the address. */
  label: string;
  createdAt: string;
  /** Last link check: could it be opened without signing in? */
  check?: LinkCheck;
}

export interface LinkCheck {
  at: string;
  ok: boolean;
  /** HTTP status, 0 when the request failed. */
  status: number;
  /** What went wrong, in plain words. Empty when fine. */
  note: string;
}

export const MAX_STEPS = 200;
export const MAX_LINKS = 100;

/** Starter workflow offered when a hackathon has no steps yet. */
export const STARTER_STEPS: { stage: StageId; title: string }[] = [
  { stage: "plan", title: "Read the rules, themes and judging criteria" },
  { stage: "plan", title: "Pick the problem and the idea" },
  { stage: "plan", title: "Agree on scope and who does what" },
  { stage: "design", title: "Sketch the user flow" },
  { stage: "design", title: "Design the main screens" },
  { stage: "design", title: "Choose the architecture and stack" },
  { stage: "build", title: "Set up the repository" },
  { stage: "build", title: "Build the core feature" },
  { stage: "build", title: "Deploy a working demo" },
  { stage: "submit", title: "Record the demo video" },
  { stage: "submit", title: "Write the README and project description" },
  { stage: "submit", title: "Submit before the deadline" },
];

export const isStage = (v: unknown): v is StageId => STAGES.some((s) => s.id === v);
export const isLinkKind = (v: unknown): v is LinkKind => LINK_KINDS.some((k) => k.id === v);

export function stepProgress(steps: Step[] | undefined) {
  const list = steps ?? [];
  const done = list.filter((s) => s.done).length;
  return { done, total: list.length };
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
const onHost = (h: string, domains: string[]) => domains.some((d) => h === d || h.endsWith(`.${d}`));

/** Best guess of what a pasted link is, from its address. */
export function guessLinkKind(url: string): LinkKind {
  const h = host(url);
  if (!h) return "other";
  if (onHost(h, ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org", "huggingface.co", "replit.com", "codesandbox.io", "stackblitz.com"])) return "repo";
  if (onHost(h, ["linkedin.com", "x.com", "twitter.com", "dev.to", "medium.com", "hashnode.dev", "hashnode.com", "instagram.com", "threads.net", "reddit.com", "facebook.com", "bsky.app", "substack.com"])) return "post";
  if (onHost(h, ["docs.google.com", "drive.google.com", "slides.google.com", "notion.so", "notion.site", "figma.com", "canva.com", "youtube.com", "youtu.be", "loom.com", "vimeo.com", "devpost.com", "devfolio.co", "pitch.com", "gamma.app", "onedrive.live.com", "sharepoint.com", "dropbox.com"]) || /\.(pdf|pptx?|docx?|key)$/i.test(url.split(/[?#]/)[0]))
    return "doc";
  return "other";
}

/** What to show for a link: its label, else host and path without the scheme. */
export function linkText(link: Pick<HackathonLink, "url" | "label">) {
  if (link.label) return link.label;
  try {
    const u = new URL(link.url);
    const path = u.pathname.replace(/\/$/, "");
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return link.url;
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export type StepInput = Pick<Step, "title" | "stage" | "done" | "owner">;

/** Validates a new step (title and stage) or, with `partial`, a change to one. */
export function parseStepInput(body: unknown, partial = false): Parsed<Partial<StepInput>> {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const has = (k: string) => k in b && b[k] !== undefined;
  const value: Partial<StepInput> = {};
  if (!partial || has("title")) {
    const title = str(b.title, 300);
    if (!title) return { ok: false, error: "Write what the step is." };
    value.title = title;
  }
  if (!partial || has("stage")) {
    if (!isStage(b.stage)) return { ok: false, error: "Pick a stage: planning, design, build or submission." };
    value.stage = b.stage;
  }
  if (has("done")) {
    if (typeof b.done !== "boolean") return { ok: false, error: "Done must be true or false." };
    value.done = b.done;
  }
  if (has("owner")) value.owner = str(b.owner, 80);
  if (partial && Object.keys(value).length === 0) return { ok: false, error: "Nothing to change." };
  return { ok: true, value };
}

export type LinkInput = Pick<HackathonLink, "kind" | "url" | "label">;

/** Validates a new link or, with `partial`, a change to one. A missing kind is guessed from the address. */
export function parseLinkInput(body: unknown, partial = false): Parsed<Partial<LinkInput>> {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;
  const has = (k: string) => k in b && b[k] !== undefined;
  const value: Partial<LinkInput> = {};
  if (!partial || has("url")) {
    const url = str(b.url, 2000);
    if (!safeUrl(url)) return { ok: false, error: "Enter a valid http(s) link." };
    value.url = url;
  }
  if (has("kind")) {
    if (!isLinkKind(b.kind)) return { ok: false, error: "Pick a link type: repository, post, submission document or other." };
    value.kind = b.kind;
  } else if (!partial) value.kind = guessLinkKind(value.url!);
  if (!partial || has("label")) value.label = str(b.label, 200);
  if (partial && Object.keys(value).length === 0) return { ok: false, error: "Nothing to change." };
  return { ok: true, value };
}
