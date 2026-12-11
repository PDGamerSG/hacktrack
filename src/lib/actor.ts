import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is making the current request: the team member this device picked and the device's id,
 * sent by the page as headers. Not a login: it records who did what, and anyone could pick any name.
 */
export interface Actor {
  memberId: string;
  device: string;
}

export const MEMBER_HEADER = "x-hacktrack-member";
export const DEVICE_HEADER = "x-hacktrack-device";

const store = new AsyncLocalStorage<Actor>();
const nobody: Actor = { memberId: "", device: "" };

const clean = (value: string | null | undefined) => {
  try {
    return decodeURIComponent(value ?? "").trim().slice(0, 64);
  } catch {
    return "";
  }
};

export const actorFrom = (get: (name: string) => string | null | undefined): Actor => ({
  memberId: clean(get(MEMBER_HEADER)),
  device: clean(get(DEVICE_HEADER)),
});

/** Runs a task as someone, outside a request: tests and scripts. */
export const runAs = <T>(actor: Actor, task: () => T) => store.run(actor, task);

/** The sender of the request being handled, or nobody outside a request. */
export async function requestActor(): Promise<Actor> {
  const set = store.getStore();
  if (set) return set;
  try {
    const { headers } = await import("next/headers");
    const list = await headers();
    return actorFrom((name) => list.get(name));
  } catch {
    return nobody;
  }
}
