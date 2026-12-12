import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Budgets" };

export default function Page() {
  return (
    <ComingSoon
      title="Budgets"
      description="Monthly limits overall and by category."
      phase={5}
      features={[
        "Monthly and per-category budgets",
        "Alerts at 70%, 85% and 100%",
        "Budget versus actual",
        "Historical budget performance",
      ]}
    />
  );
}
