import { Bell } from "lucide-react";
import { cache } from "react";
import { getAuthUser } from "@/server/auth";
import { listAlerts } from "@/server/alerts";
import { getProfile } from "@/server/profile";
import { createClient } from "@/lib/supabase/server";
import { AlertsBellClient } from "./alerts-bell-client";

// The bell renders in both the desktop sidebar and the mobile header: load once per request.
const load = cache(async () => Promise.all([getProfile(), listAlerts(await createClient(), 15)]));

/** Server part: loads the latest alerts for the signed-in user (RLS-scoped). */
export async function AlertsBell() {
  const user = await getAuthUser();
  if (!user) return null;
  const [profile, { items, unread }] = await load();
  return <AlertsBellClient items={items} unread={unread} currency={profile.currency} timezone={profile.timezone} />;
}

export function AlertsBellSkeleton() {
  return <span className="grid size-8 place-items-center text-muted-foreground/50"><Bell className="size-4" /></span>;
}
