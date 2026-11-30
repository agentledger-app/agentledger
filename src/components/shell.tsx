"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { signOutAction } from "@/app/auth-actions";
import { SignOutButton } from "@/components/account-panels";
import { hapticSelection, registerPushAndCache } from "@/lib/native";

const TABS = [
  { href: "/", label: "Planner", icon: "home" },
  { href: "/dashboard", label: "Dashboard", icon: "gauge" },
  { href: "/ledger", label: "Ledger", icon: "bars" },
  { href: "/router", label: "Router", icon: "branch" },
  { href: "/budgets", label: "Budgets", icon: "wallet" },
] as const;

const MORE = [
  { href: "/forecast", label: "Forecaster" },
  { href: "/linter", label: "Context linter" },
  { href: "/opportunities", label: "Opportunities" },
  { href: "/prices", label: "Price table" },
  { href: "/account", label: "Account" },
  { href: "/privacy", label: "Privacy" },
];

function Icon({ name }: { name: string }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (name === "home") return <svg {...common}><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" /></svg>;
  if (name === "gauge") return <svg {...common}><path d="M5 16a7 7 0 0 1 14 0" /><path d="M12 16 15.2 11.5" /><path d="M5 16h14" /></svg>;
  if (name === "bars") return <svg {...common}><path d="M4 19V10M10 19V5M16 19v-7M21 19H3" /></svg>;
  if (name === "branch") return <svg {...common}><circle cx="6" cy="6" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="12" r="2" /><path d="M6 8v8M8 6h6a4 4 0 0 1 4 4" /></svg>;
  return <svg {...common}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></svg>;
}

function Brand() {
  return (
    <Link href="/" className="al-brand" aria-label="AgentLedger home">
      <img src="/brand/logo-mark.svg" alt="" width={28} height={28} />
      <span className="al-word">AgentLedger</span>
    </Link>
  );
}

export function Shell({ alerts, user, children }: { alerts: number; user: { email: string; local: boolean }; children: React.ReactNode }) {
  const path = usePathname();
  const on = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  useEffect(() => {
    registerPushAndCache().catch(() => undefined);
  }, []);
  return (
    <div className="vx">
      <aside className="al-side">
        <div className="brand"><Brand /></div>
        <nav className="al-side-nav" aria-label="Main">
          {TABS.map((tab) => (
            <Link key={tab.href} href={tab.href} className={on(tab.href) ? "item active" : "item"} onClick={() => hapticSelection()}>
              <Icon name={tab.icon} />
              {tab.label}
            </Link>
          ))}
        </nav>
        <nav className="al-side-sub" aria-label="More">
          {MORE.map((item) => (
            <Link key={item.href} href={item.href} className={on(item.href) ? "item active" : "item"}>{item.label}</Link>
          ))}
        </nav>
        <div className="al-side-user">
          <span className="who" title={user.email}>{user.email}</span>
          {user.local ? null : <form action={signOutAction}><SignOutButton /></form>}
        </div>
      </aside>
      <div>
        <header className="al-top">
          <Brand />
          <div className="al-acts">
            <Link className="al-pill" href="/#compose">New plan</Link>
            <Link className="al-bell" href="/budgets" aria-label="Budget alerts">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
                <path d="M10 20a2 2 0 0 0 4 0" />
              </svg>
              {alerts > 0 ? <span className="al-badge">{alerts > 9 ? "9+" : alerts}</span> : null}
            </Link>
            <Link className="al-avatar" href="/account" aria-label={`Account: ${user.email}`} title={user.email}>
              {(user.email.trim()[0] || "A").toUpperCase()}
            </Link>
          </div>
        </header>
        <main className="al-main">{children}</main>
      </div>
      <nav className="al-tabs" aria-label="Main">
        {TABS.map((tab) => (
          <Link key={tab.href} href={tab.href} className={on(tab.href) ? "active" : undefined} aria-current={on(tab.href) ? "page" : undefined} onClick={() => hapticSelection()}>
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
