import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  return (
    <ComingSoon
      title="Transactions"
      description="Every expense, refund and reversal in one place."
      phase={3}
      features={[
        "Add, edit and delete transactions",
        "Search and filter by date, category, merchant, payment method, tags",
        "CSV statement import with column mapping",
        "Duplicate detection across sources",
        "Refund and reversal linking",
        "Change history per transaction",
      ]}
    />
  );
}
