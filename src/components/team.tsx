"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useSyncExternalStore } from "react";
import { UserRound } from "lucide-react";
import { MEMBER_KEY } from "@/lib/client";
import { sameName, type Member } from "@/lib/team";

/* The team list comes from the server once per page; "who am I" is this device's pick from it. */

const TeamContext = createContext<Member[]>([]);
export const TeamProvider = ({ team, children }: { team: Member[]; children: React.ReactNode }) => <TeamContext.Provider value={team}>{children}</TeamContext.Provider>;
export const useTeam = () => useContext(TeamContext);
export const useTeamNames = () => useTeam().map((m) => m.name);

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};
const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};
export function saveMe(memberId: string) {
  try {
    if (memberId) localStorage.setItem(MEMBER_KEY, memberId);
    else localStorage.removeItem(MEMBER_KEY);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

/** The team member this device picked, or null. */
export function useMe(): Member | null {
  const team = useTeam();
  const id = useSyncExternalStore(subscribe, () => read(MEMBER_KEY), () => "");
  return team.find((m) => m.id === id) ?? null;
}
export const useMyName = () => useMe()?.name ?? "";

const PICK_EVENT = "hacktrack-pick-me";
/** Points the person at the "You are" picker: used when an action needs a name. */
export function requestPick() {
  window.dispatchEvent(new Event(PICK_EVENT));
}

/** "You are: [name]" in the top bar. Picking a name is not a login: it labels this device's changes. */
export function MeSelect() {
  const team = useTeam();
  const me = useMe();
  const id = useId();
  const select = useRef<HTMLSelectElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Earlier versions saved a typed name: pick the team member with that name.
    if (me || !team.length) return;
    const old = read("hacktrack-name");
    const match = old && team.find((m) => sameName(m.name, old));
    if (match) saveMe(match.id);
  }, [me, team]);

  useEffect(() => {
    const onPick = () => {
      select.current?.focus();
      wrap.current?.classList.remove("flash");
      void wrap.current?.offsetWidth;
      wrap.current?.classList.add("flash");
    };
    window.addEventListener(PICK_EVENT, onPick);
    return () => window.removeEventListener(PICK_EVENT, onPick);
  }, []);

  if (!team.length)
    return (
      <Link href="/settings#team" className="me-select me-empty" title="Add the team in Settings, then pick yourself">
        <UserRound size={15} aria-hidden /> Add your team
      </Link>
    );

  return (
    <div ref={wrap} className={`me-select${me ? "" : " unset"}`}>
      <label htmlFor={id}>
        <UserRound size={15} aria-hidden /> <span>You are</span>
      </label>
      <select id={id} ref={select} value={me?.id ?? ""} onChange={(e) => saveMe(e.target.value)}>
        <option value="">Pick your name</option>
        {team.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * A select of team names. `emptyLabel` is the "nobody" choice. A saved name that is no
 * longer on the team stays listed, so editing does not silently drop it.
 */
export function PersonSelect({
  value,
  onChange,
  emptyLabel = "Anyone",
  label,
  className,
  disabled,
}: {
  value: string;
  onChange: (name: string) => void;
  emptyLabel?: string;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  const names = useTeamNames();
  const match = value ? names.find((n) => sameName(n, value)) : "";
  const known = !value || Boolean(match);
  return (
    <select aria-label={label} className={className} value={match || value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {names.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
      {!known && <option value={value}>{value} (not on the team)</option>}
    </select>
  );
}
