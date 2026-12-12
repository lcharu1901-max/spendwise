import { LogInIcon } from "lucide-react";
import Link from "next/link";
import { getAuthUser } from "@/server/auth";
import { UserMenuClient } from "./user-menu-client";

export async function UserMenu() {
  const user = await getAuthUser();
  if (!user) {
    return (
      <Link href="/login" className="flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
        <LogInIcon className="size-4" /> Sign in
      </Link>
    );
  }
  return <UserMenuClient email={user.email ?? "Signed in"} />;
}

export function UserMenuSkeleton() {
  return (
    <div className="flex h-10 items-center gap-2.5 px-2.5">
      <div className="size-7 animate-pulse rounded-full bg-muted" />
      <div className="h-3 w-28 animate-pulse rounded bg-muted" />
    </div>
  );
}
