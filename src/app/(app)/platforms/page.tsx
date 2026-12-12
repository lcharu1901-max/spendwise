import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Platforms" };

export default function Page() {
  return (
    <ComingSoon
      title="Platforms"
      description="Spending by merchant and platform."
      phase={4}
      features={[
        "Total, count and average per platform",
        "Share of total spend",
        "Month-over-month comparison",
        "Platform trends over time",
        "Merchant normalisation and merging",
      ]}
    />
  );
}
