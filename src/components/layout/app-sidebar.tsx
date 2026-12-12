import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./logo";
import { NavLinks } from "./nav-links";
import { ThemeToggle } from "./theme-toggle";

/** Desktop sidebar (lg+). Static shell; the user slot streams in behind Suspense. */
export function AppSidebar({ userSlot, alertsSlot }: { userSlot: ReactNode; alertsSlot: ReactNode }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
      <div className="flex h-14 items-center justify-between px-5">
        <Link href="/" aria-label="SpendWise home">
          <Logo />
        </Link>
        <div className="flex items-center gap-0.5">
          {alertsSlot}
          <ThemeToggle />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <NavLinks />
      </div>
      <div className="border-t border-sidebar-border p-3">{userSlot}</div>
    </aside>
  );
}
