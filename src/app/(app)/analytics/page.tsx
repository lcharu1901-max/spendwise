import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Analytics" };

export default function Page() {
  return (
    <ComingSoon
      title="Analytics"
      description="Weekly and monthly spending in detail."
      phase={4}
      features={[
        "Monday–Sunday daily chart",
        "Highest and lowest spending days",
        "Monthly category and platform breakdown",
        "Budget versus actual",
        "Six-month historical comparison",
      ]}
    />
  );
}
