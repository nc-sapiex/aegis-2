"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/treasury", label: "Overview" },
  { href: "/treasury/register", label: "Investment register" },
  { href: "/treasury/reconciliation", label: "SGL / CSGL reconciliation" },
  { href: "/treasury/brokers", label: "Brokers" },
  { href: "/treasury/interbank", label: "Inter-bank exposure" },
  { href: "/treasury/certifications", label: "Quarterly certification" },
  { href: "/treasury/limits", label: "Limits" },
];

export function TreasurySubnav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Treasury"
      className="flex flex-wrap gap-x-5 gap-y-1 border-b border-[color:hsl(var(--border))] pb-2 text-[13px]"
    >
      {ITEMS.map((item) => {
        const active =
          item.href === "/treasury"
            ? pathname === "/treasury"
            : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "py-1",
              active
                ? "text-[color:hsl(var(--foreground))] shadow-[inset_0_-2px_0_hsl(var(--primary))]"
                : "text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
