import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Spending comparison" };

export default function Page() {
  return (
    <ComingSoon
      title="Spending comparison"
      description="Compare periods fairly: same elapsed days, same timezone."
      phase={4}
      features={[
        "This week vs last week",
        "This month vs last month",
        "Custom range comparison",
        "Category and platform changes",
        "Daily average comparison",
      ]}
    />
  );
}
