import Link from "next/link";
import { cn } from "@/lib/utils";

export type RiskMisSection =
  "overview" | "dashboards" | "housekeeping" | "inspection-pack";

const ITEMS: { id: RiskMisSection; href: string; label: string }[] = [
  { id: "overview", href: "/risk-mis", label: "Overview" },
  { id: "dashboards", href: "/risk-mis/dashboards", label: "RMC/Board MIS" },
  { id: "housekeeping", href: "/risk-mis/housekeeping", label: "Housekeeping" },
  {
    id: "inspection-pack",
    href: "/risk-mis/inspection-pack",
    label: "RBI inspection pack",
  },
];

/** Section links under the page title, filtered to what the user may open. */
export function RiskMisSubnav({
  current,
  visible,
}: {
  current: RiskMisSection;
  visible: RiskMisSection[];
}) {
  return (
    <nav
      aria-label="Risk MIS sections"
      className="flex flex-wrap gap-5 border-b border-[color:hsl(var(--border))] pb-2 text-[13px]"
    >
      {ITEMS.filter((i) => visible.includes(i.id)).map((i) => (
        <Link
          key={i.id}
          href={i.href}
          aria-current={i.id === current ? "page" : undefined}
          className={cn(
            "pb-1",
            i.id === current
              ? "border-b-2 border-[color:hsl(var(--primary))] text-[color:hsl(var(--foreground))]"
              : "text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
