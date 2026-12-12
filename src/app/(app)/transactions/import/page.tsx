import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ImportWizard } from "@/components/import/import-wizard";
import { RecentImports } from "@/components/import/recent-imports";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { listRecentImports } from "@/server/imports";
import { getProfile } from "@/server/profile";
import { getRefData } from "@/server/transactions";

export const metadata: Metadata = { title: "Import statement" };

async function Wizard() {
  const [profile, ref] = await Promise.all([getProfile(), getRefData()]);
  return (
    <ImportWizard currency={profile.currency} timezone={profile.timezone}
      paymentMethods={ref.paymentMethods.filter((p) => !p.is_archived).map((p) => ({ id: p.id, name: p.name }))} />
  );
}

async function History() {
  const [batches, profile] = await Promise.all([listRecentImports(), getProfile()]);
  if (!batches.length) return null;
  return (
    <Card>
      <CardHeader><CardTitle>Recent imports</CardTitle></CardHeader>
      <CardContent><RecentImports batches={batches} timezone={profile.timezone} /></CardContent>
    </Card>
  );
}

export default function ImportPage() {
  return (
    <>
      <PageHeader
        title="Import statement"
        description="Bring in expenses from a bank or credit-card CSV. You review every row before anything is saved."
        actions={<Button asChild variant="ghost"><Link href="/transactions"><ArrowLeft /> Transactions</Link></Button>}
      />
      <div className="space-y-6">
        <Suspense fallback={<Skeleton className="h-52 rounded-xl" />}><Wizard /></Suspense>
        <Suspense fallback={null}><History /></Suspense>
        <Card>
          <CardHeader><CardTitle>How imports work</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-[13px] text-muted-foreground">
            <p>Debits become expenses. Money in is skipped unless it reads like a refund or reversal; salary and other income are never imported.</p>
            <p>Credit-card bill payments and transfers between your own accounts are flagged and left unselected, so card purchases aren’t counted twice.</p>
            <p>Rows that match a transaction you already have (entered by hand or imported earlier) are flagged for review. Importing the same file again skips rows already imported.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
