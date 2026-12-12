import "server-only";
import { cache } from "react";
import { SUPPORTED_CURRENCIES, type CurrencyCode } from "@/lib/money";
import { isoToWeekStartsOn, isValidTimeZone, type WeekStartsOn } from "@/lib/time/periods";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "./auth";

export interface Profile {
  id: string;
  email: string | null;
  displayName: string | null;
  currency: CurrencyCode;
  timezone: string;
  weekStartsOn: WeekStartsOn;
}

export const getProfile = cache(async (): Promise<Profile> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, email, display_name, currency, timezone, week_starts_on")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Could not load profile (${error.code})`);

  const currency = (SUPPORTED_CURRENCIES as readonly string[]).includes(data?.currency) ? (data!.currency as CurrencyCode) : "INR";
  const timezone = data?.timezone && isValidTimeZone(data.timezone) ? data.timezone : "Asia/Kolkata";
  return {
    id: user.id,
    email: data?.email ?? user.email,
    displayName: data?.display_name ?? null,
    currency,
    timezone,
    weekStartsOn: isoToWeekStartsOn(data?.week_starts_on ?? 1),
  };
});
