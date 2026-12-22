import Link from "next/link";
import {
  Car,
  Flame,
  Cpu,
  Hammer,
  Wrench,
  Laptop,
  GraduationCap,
  Briefcase,
  Dumbbell,
  Salad,
  HelpCircle,
  type LucideIcon,
} from "lucide-react";
import type { Category } from "@/lib/types";

const ICONS: Record<string, LucideIcon> = {
  Car,
  Flame,
  Cpu,
  Hammer,
  Wrench,
  Laptop,
  GraduationCap,
  Briefcase,
  Dumbbell,
  Salad,
};

export function CategoryCard({ category }: { category: Category }) {
  const Icon = (category.icon && ICONS[category.icon]) || HelpCircle;
  return (
    <Link prefetch={false} href={`/search?category=${category.slug}`} className="block">
      <div className="group flex min-h-28 flex-col justify-between rounded-2xl border border-border bg-card p-4 transition-colors hover:border-white/15 hover:bg-secondary">
        <Icon className="size-6 text-primary" />
        <span className="text-[15px] font-semibold">{category.name}</span>
      </div>
    </Link>
  );
}
