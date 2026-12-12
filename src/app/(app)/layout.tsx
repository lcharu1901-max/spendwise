import { Suspense } from "react";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AlertsBell, AlertsBellSkeleton } from "@/components/layout/alerts-bell";
import { MobileHeader } from "@/components/layout/mobile-header";
import { UserMenu, UserMenuSkeleton } from "@/components/layout/user-menu";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const user = (
    <Suspense fallback={<UserMenuSkeleton />}>
      <UserMenu />
    </Suspense>
  );
  const alerts = (
    <Suspense fallback={<AlertsBellSkeleton />}>
      <AlertsBell />
    </Suspense>
  );
  return (
    <div className="flex min-h-dvh flex-1">
      <AppSidebar userSlot={user} alertsSlot={alerts} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileHeader userSlot={user} alertsSlot={alerts} />
        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</main>
      </div>
    </div>
  );
}
