import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { OverviewDashboard, OverviewSkeleton } from "@/components/overview/overview-dashboard";
import { PeriodFilter } from "@/components/overview/period-filter";
import { getOverview } from "@/server/overview";

export const metadata: Metadata = { title: "Overview" };

async function OverviewContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { data, filter } = await getOverview(await searchParams);
  return <OverviewDashboard data={data} filterError={filter.error} />;
}

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Where your money went, and how it compares."
        actions={
          <Suspense fallback={<div className="h-8 w-[420px] max-w-full animate-pulse rounded-lg bg-muted" />}>
            <PeriodFilter />
          </Suspense>
        }
      />
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}
