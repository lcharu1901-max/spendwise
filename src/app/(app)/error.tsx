"use client";
import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <Card>
      <EmptyState
        icon={TriangleAlertIcon}
        title="Something went wrong loading this page"
        className="py-20"
        action={<Button variant="secondary" size="sm" onClick={reset}><RotateCwIcon /> Try again</Button>}
      >
        Your data is safe. This is usually a temporary connection problem.
        {error.digest && <span className="mt-2 block font-mono text-xs text-subtle-foreground">Reference: {error.digest}</span>}
      </EmptyState>
    </Card>
  );
}
