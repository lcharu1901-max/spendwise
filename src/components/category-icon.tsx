import {
  BadgePercent, Bike, Car, CircleDashed, Clapperboard, Fuel, Gift, GraduationCap, HeartPulse, House,
  Receipt, Repeat, ShoppingBag, ShoppingBasket, Sparkles, Tag, Utensils, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Whitelisted icon names stored in categories.icon (kebab-case lucide names).
const ICONS: Record<string, LucideIcon> = {
  bike: Bike, utensils: Utensils, "shopping-basket": ShoppingBasket, "shopping-bag": ShoppingBag, car: Car,
  fuel: Fuel, clapperboard: Clapperboard, repeat: Repeat, receipt: Receipt, "heart-pulse": HeartPulse,
  "graduation-cap": GraduationCap, sparkles: Sparkles, home: House, gift: Gift, "badge-percent": BadgePercent,
  "circle-dashed": CircleDashed,
};

export const CATEGORY_ICON_NAMES = Object.keys(ICONS);

export function CategoryIcon({ icon, className }: { icon: string | null | undefined; className?: string }) {
  const Icon = (icon && ICONS[icon]) || Tag;
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-muted-foreground", className)}>
      <Icon className="size-4" />
    </span>
  );
}
