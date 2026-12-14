import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { Logo } from "@/components/layout/logo";

export const metadata: Metadata = { title: "Set a new password" };

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">
        <Logo className="mb-10 justify-center" />
        <div className="rounded-2xl border border-border bg-card p-7">
          <h1 className="text-xl font-semibold tracking-tight">Set a new password</h1>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">Use at least 8 characters.</p>
          <ResetPasswordForm />
        </div>
      </div>
    </main>
  );
}
