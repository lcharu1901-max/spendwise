"use client";
import { Loader2 } from "lucide-react";
import { useActionState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SUPPORTED_CURRENCIES } from "@/lib/money";
import type { ActionResult } from "@/server/action-result";
import { updateProfile } from "@/server/actions/settings";
import { useActionFeedback } from "./use-action-feedback";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function ProfileForm({ displayName, email, currency, timezone, weekStartsOnIso }: {
  displayName: string | null; email: string | null; currency: string; timezone: string; weekStartsOnIso: number;
}) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(updateProfile, null);
  const fe = useActionFeedback(state);
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [];
    }
  }, []);

  return (
    <form action={action} className="grid max-w-xl gap-4" noValidate>
      <Field id="displayName" label="Name" error={fe.displayName}>
        <Input id="displayName" name="displayName" defaultValue={displayName ?? ""} maxLength={120} autoComplete="name" />
      </Field>
      <Field id="email" label="Email" hint="Your sign-in email. It can't be changed here.">
        <Input id="email" value={email ?? ""} disabled readOnly />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="currency" label="Currency" error={fe.currency} hint="Display currency. Amounts aren't converted.">
          <NativeSelect id="currency" name="currency" defaultValue={currency}>
            {SUPPORTED_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </NativeSelect>
        </Field>
        <Field id="weekStartsOn" label="Week starts on" error={fe.weekStartsOn}>
          <NativeSelect id="weekStartsOn" name="weekStartsOn" defaultValue={String(weekStartsOnIso)}>
            {DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </NativeSelect>
        </Field>
      </div>
      <Field id="timezone" label="Timezone" error={fe.timezone} hint="Days, weeks and months are calculated on this clock.">
        <Input id="timezone" name="timezone" defaultValue={timezone} list="tz-list" autoComplete="off" required />
        <datalist id="tz-list">{zones.map((z) => <option key={z} value={z} />)}</datalist>
      </Field>
      <div><Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save preferences</Button></div>
    </form>
  );
}
