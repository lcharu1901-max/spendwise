"use client";
import { ArrowRightIcon, LoaderCircleIcon, MailCheckIcon } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendMagicLink, signInWithGoogle, type MagicLinkState } from "@/server/actions/auth";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-4">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.5 5.5 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.01-3.1Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77Z" />
    </svg>
  );
}

const ERRORS: Record<string, string> = {
  link: "That sign-in link is invalid or has expired. Request a new one.",
  oauth: "Google sign-in couldn't be started. Try again or use email.",
  rate_limited: "Too many sign-in attempts. Please wait a while and try again.",
};

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  const [state, action, pending] = useActionState<MagicLinkState, FormData>(sendMagicLink, { status: "idle" });

  if (state.status === "sent") {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center animate-in fade-in-0 slide-in-from-bottom-1">
        <span className="grid size-11 place-items-center rounded-full bg-primary-soft text-primary">
          <MailCheckIcon className="size-5" />
        </span>
        <h2 className="text-base font-semibold">Check your inbox</h2>
        <p className="text-sm text-muted-foreground">
          We sent a sign-in link to <span className="font-medium text-foreground">{state.email}</span>. It expires in one hour.
        </p>
      </div>
    );
  }

  const message = state.status === "error" ? state.message : error ? ERRORS[error] : undefined;

  return (
    <div className="flex flex-col gap-5">
      {message && (
        <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-[13px] text-danger">{message}</p>
      )}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next ?? ""} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required autoFocus />
        </div>
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? <LoaderCircleIcon className="animate-spin" /> : <ArrowRightIcon />}
          Email me a sign-in link
        </Button>
      </form>
      <div className="flex items-center gap-3 text-xs text-subtle-foreground">
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
      </div>
      <form action={signInWithGoogle}>
        <input type="hidden" name="next" value={next ?? ""} />
        <Button type="submit" variant="secondary" className="w-full">
          <GoogleMark /> Continue with Google
        </Button>
      </form>
    </div>
  );
}
