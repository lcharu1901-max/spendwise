import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Settings & Gmail" };

export default function Page() {
  return (
    <ComingSoon
      title="Settings & Gmail"
      description="Preferences, data and email import."
      phase={6}
      features={[
        "Currency, timezone and week start",
        "Categories, merchants and payment methods",
        "Connect Gmail (read-only) with automatic and manual sync",
        "Review queue for uncertain transactions",
        "Sync history and disconnection",
        "Data export",
      ]}
    />
  );
}
