import {
  ArrowLeftRight, ChartColumnBig, GitCompareArrows, LayoutDashboard, Lightbulb, PiggyBank,
  Repeat, Settings, Store, Target, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_SECTIONS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { href: "/platforms", label: "Platforms", icon: Store },
    ],
  },
  {
    title: "Analyse",
    items: [
      { href: "/analytics", label: "Analytics", icon: ChartColumnBig },
      { href: "/compare", label: "Spending comparison", icon: GitCompareArrows },
      { href: "/insights", label: "Insights", icon: Lightbulb },
    ],
  },
  {
    title: "Plan",
    items: [
      { href: "/budgets", label: "Budgets", icon: Target },
      { href: "/subscriptions", label: "Subscriptions", icon: Repeat },
      { href: "/goals", label: "Savings goals", icon: PiggyBank },
    ],
  },
  {
    items: [{ href: "/settings", label: "Settings & Gmail", icon: Settings }],
  },
];

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" || pathname === "/preview" : pathname === href || pathname.startsWith(href + "/");
}
