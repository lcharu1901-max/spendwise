import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Subscriptions" };

export default function Page() {
  return (
    <ComingSoon
      title="Subscriptions"
      description="Recurring payments, detected and tracked."
      phase={7}
      features={[
        "Automatic recurring-payment detection",
        "Next expected payment",
        "Monthly and annual subscription cost",
        "Manual corrections and cancellation tracking",
      ]}
    />
  );
}
