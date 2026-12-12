import { Mail } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { CategoriesManager } from "@/components/settings/categories-manager";
import { MerchantsManager } from "@/components/settings/merchants-manager";
import { PaymentMethodsManager } from "@/components/settings/payment-methods-manager";
import { ProfileForm } from "@/components/settings/profile-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getProfile } from "@/server/profile";
import { getCategories, getMerchants, getPaymentMethods } from "@/server/settings";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  { key: "profile", label: "Preferences" },
  { key: "categories", label: "Categories" },
  { key: "merchants", label: "Merchants" },
  { key: "payment-methods", label: "Payment methods" },
  { key: "gmail", label: "Gmail" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

async function TabContent({ tab }: { tab: TabKey }) {
  switch (tab) {
    case "profile": {
      const p = await getProfile();
      return <ProfileForm displayName={p.displayName} email={p.email} currency={p.currency} timezone={p.timezone} weekStartsOnIso={p.weekStartsOn === 0 ? 7 : p.weekStartsOn} />;
    }
    case "categories":
      return <CategoriesManager categories={await getCategories()} />;
    case "merchants": {
      const [merchants, categories] = await Promise.all([getMerchants(), getCategories()]);
      return <MerchantsManager merchants={merchants} categories={categories} />;
    }
    case "payment-methods":
      return <PaymentMethodsManager methods={await getPaymentMethods()} />;
    case "gmail":
      return (
        <Card>
          <CardContent>
            <EmptyState icon={Mail} title="Gmail import arrives in Phase 6" action={<Badge variant="neutral">Not connected</Badge>}>
              Connect Gmail with read-only access to pick up order, payment and bank alerts automatically. Uncertain matches will go to a review queue; email bodies are never stored.
            </EmptyState>
          </CardContent>
        </Card>
      );
  }
}

async function Tabs({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const raw = (await searchParams).tab;
  const tab: TabKey = TABS.some((t) => t.key === raw) ? (raw as TabKey) : "profile";
  return (
    <>
      <nav aria-label="Settings sections" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-border px-1">
        {TABS.map((t) => (
          <Link key={t.key} href={t.key === "profile" ? "/settings" : `/settings?tab=${t.key}`} scroll={false}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {t.label}
          </Link>
        ))}
      </nav>
      <Suspense key={tab} fallback={<div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>}>
        <TabContent tab={tab} />
      </Suspense>
    </>
  );
}

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <>
      <PageHeader title="Settings" description="Preferences, categories, merchants and payment methods." />
      <Suspense fallback={<Skeleton className="h-10 rounded-lg" />}>
        <Tabs searchParams={searchParams} />
      </Suspense>
    </>
  );
}
