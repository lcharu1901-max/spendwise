import { FlaskConicalIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { OverviewDashboard, OverviewSkeleton } from "@/components/overview/overview-dashboard";
import { PeriodFilter } from "@/components/overview/period-filter";
import { buildPreviewData } from "@/dev/preview-data";
import { buildOverview } from "@/lib/analytics/overview";
import { resolveFilter } from "@/lib/analytics/filters";

export const metadata: Metadata = { title: "Preview (sample data)", robots: { index: false } };

// Available in development, or in a deployment only when explicitly enabled.
const enabled = process.env.NODE_ENV !== "production" || process.env.SPENDWISE_ENABLE_PREVIEW === "true";

async function PreviewContent({ searchParams }: { searchParams: PageProps<"/preview">["searchParams"] }) {
  const sp = await searchParams;
  await io(); // "now" must be read per request, never baked into the static shell
  const now = new Date();
  const ctx = { timezone: "Asia/Kolkata", weekStartsOn: 1 as const, now };
  const filter = resolveFilter(sp, ctx);
  const sample = buildPreviewData(now);
  const data = buildOverview({ ctx, currency: "INR", ...sample, filter: { range: filter.range, label: filter.label } });
  return <OverviewDashboard data={data} filterError={filter.error} />;
}

export default function PreviewPage({ searchParams }: PageProps<"/preview">) {
  if (!enabled) notFound();
  return (
    <>
      <div className="mb-6 flex items-center gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
        <FlaskConicalIcon className="size-4 shrink-0" />
        <span><strong className="font-semibold">Preview with sample data.</strong> These are generated example transactions, not your real spending.</span>
      </div>
      <PageHeader
        title="Overview"
        description="Where your money went, and how it compares."
        actions={<Suspense fallback={null}><PeriodFilter /></Suspense>}
      />
      <Suspense fallback={<OverviewSkeleton />}>
        <PreviewContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}
