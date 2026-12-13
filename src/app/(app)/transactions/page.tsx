import { Download, FileUp, Receipt, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/transactions/pagination";
import { SummaryBar } from "@/components/transactions/summary-bar";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { AddTransactionButton, TransactionsView } from "@/components/transactions/transactions-view";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { hasActiveFilters, parseListFilters } from "@/lib/transactions/list-filters";
import { getProfile } from "@/server/profile";
import { getRefData, listTransactions } from "@/server/transactions";

export const metadata: Metadata = { title: "Transactions" };

async function HeaderActions() {
  const [refData, profile] = await Promise.all([getRefData(), getProfile()]);
  return <AddTransactionButton refData={refData} timezone={profile.timezone} currency={profile.currency} />;
}

async function Filters() {
  return <TransactionFilters refData={await getRefData()} />;
}

async function Content({ searchParams }: { searchParams: PageProps<"/transactions">["searchParams"] }) {
  const params = await searchParams;
  const filters = parseListFilters(params);
  const [data, refData] = await Promise.all([listTransactions(filters), getRefData()]);
  const { profile, summary } = data;
  const filtered = hasActiveFilters(filters);

  return (
    <div className="space-y-4">
      <SummaryBar summary={summary} currency={profile.currency} />
      <Card className="overflow-hidden">
        {data.rows.length === 0 ? (
          filtered ? (
            <EmptyState icon={SearchX} title="No transactions match these filters" action={<Button asChild variant="secondary" size="sm"><Link href="/transactions">Clear filters</Link></Button>}>
              Try a wider date range or fewer filters.
            </EmptyState>
          ) : (
            <EmptyState icon={Receipt} title="No transactions yet"
              action={<Button asChild variant="secondary" size="sm"><Link href="/transactions/import"><FileUp /> Import a statement</Link></Button>}>
              Add your first expense with “Add transaction”, or import a bank or card statement (CSV).
            </EmptyState>
          )
        ) : (
          <>
            <TransactionsView rows={data.rows} refData={refData} timezone={profile.timezone} currency={profile.currency} />
            <Pagination page={data.page} pageCount={data.pageCount} params={params} total={summary.rowCount} />
          </>
        )}
      </Card>
      {summary.rowCount > 0 && (
        <p className="text-xs text-subtle-foreground">
          Totals count completed transactions that aren’t excluded. Pending, failed, cancelled and excluded items are listed but not counted.
        </p>
      )}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading transactions">
      <Skeleton className="h-[74px] rounded-xl" />
      <Card className="divide-y divide-border">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-5 py-3">
            <Skeleton className="size-8 rounded-lg" />
            <div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-40" /><Skeleton className="h-3 w-56" /></div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </Card>
    </div>
  );
}

export default function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every expense, refund and reversal."
        actions={
          <>
            <Button asChild variant="ghost"><a href="/api/export/transactions" download><Download /> Export CSV</a></Button>
            <Button asChild variant="secondary"><Link href="/transactions/import"><FileUp /> Import</Link></Button>
            <Suspense fallback={<Button disabled>Add transaction</Button>}><HeaderActions /></Suspense>
          </>
        }
      />
      <div className="space-y-4">
        <Suspense fallback={<Skeleton className="h-9 rounded-lg" />}><Filters /></Suspense>
        <Suspense fallback={<ListSkeleton />}><Content searchParams={searchParams} /></Suspense>
      </div>
    </>
  );
}
