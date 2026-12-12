import { HammerIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "./empty-state";

/** Honest placeholder for sections built in later phases. Shows what is planned, no fake numbers. */
export function ComingSoon({ title, description, phase, features }: { title: string; description: string; phase: number; features: string[] }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Card>
        <EmptyState icon={HammerIcon} title={`Arrives in phase ${phase}`} className="py-14">
          This section is planned and not built yet.
        </EmptyState>
        <ul className="mx-auto grid max-w-2xl gap-2 px-6 pb-10 text-[13px] text-muted-foreground sm:grid-cols-2">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2">
              <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-primary" />
              {f}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
