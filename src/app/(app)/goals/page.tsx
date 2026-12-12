import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Savings goals" };

export default function Page() {
  return (
    <ComingSoon
      title="Savings goals"
      description="Goals funded by spending less, without tracking income."
      phase={7}
      features={[
        "Goals with target amount and date",
        "Progress from manual contributions",
        "Progress from measured spending reductions",
        "Calendar spending heatmap",
      ]}
    />
  );
}
