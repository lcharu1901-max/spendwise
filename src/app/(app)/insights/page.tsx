import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Insights" };

export default function Page() {
  return (
    <ComingSoon
      title="Insights"
      description="Rule-based observations and potential savings."
      phase={5}
      features={[
        "Repetitive and unusually high spending",
        "Food delivery and travel patterns",
        "Spending trend over the last four weeks",
        "Potential savings calculator (clearly marked as potential)",
      ]}
    />
  );
}
