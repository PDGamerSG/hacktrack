"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, ClipboardList, Plus, Radar, Settings } from "lucide-react";
import { MeSelect } from "./team";

const links = [
  { href: "/", label: "Add", icon: Plus },
  { href: "/timeline", label: "Timeline", icon: CalendarRange },
  { href: "/tasks", label: "Tasks", icon: ClipboardList },
  { href: "/found", label: "Found", icon: Radar },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="topbar">
      <Link href="/" className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG mark */}
        <img src="/icon.svg" alt="" width={26} height={26} />
        Hacktrack
      </Link>
      <nav aria-label="Main">
        {links.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={path === href ? "active" : ""} aria-current={path === href ? "page" : undefined}>
            <Icon size={16} aria-hidden /> <span>{label}</span>
          </Link>
        ))}
      </nav>
      <MeSelect />
    </header>
  );
}
