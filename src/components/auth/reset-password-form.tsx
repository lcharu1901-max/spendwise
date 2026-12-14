"use client";
import { KeyRoundIcon, LoaderCircleIcon } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePassword, type MagicLinkState } from "@/server/actions/auth";

export function ResetPasswordForm() {
  const [state, action, pending] = useActionState<MagicLinkState, FormData>(updatePassword, { status: "idle" });
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.status === "error" && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger">{state.message}</p>}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm">Confirm new password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={8} required />
      </div>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? <LoaderCircleIcon className="animate-spin" /> : <KeyRoundIcon />} Save new password
      </Button>
    </form>
  );
}
