import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewList } from "@/components/gmail/review-list";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getReviewQueue } from "@/server/gmail/status";

export const metadata: Metadata = { title: "Review Gmail transactions" };

async function Queue() {
  const d = await getReviewQueue();
  return <ReviewList items={d.items} categories={d.categories} merchants={d.merchants} currency={d.profile.currency} timezone={d.profile.timezone} />;
}

export default function ReviewPage() {
  return (
    <>
      <PageHeader title="Review queue" description="Gmail transactions that need a quick check before they count." />
      <Suspense fallback={<div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>}><Queue /></Suspense>
    </>
  );
}
