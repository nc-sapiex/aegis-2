"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export interface GovernanceNavLink {
  href: string;
  label: string;
}

/** Sub-navigation for the governance module; links pre-filtered by permission. */
export function GovernanceNav({ links }: { links: GovernanceNavLink[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Governance"
      className="flex flex-wrap gap-5 border-b border-[color:hsl(var(--border))] text-[13px]"
    >
      {links.map((l) => {
        const active =
          l.href === "/governance"
            ? pathname === "/governance"
            : pathname === l.href || pathname.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 py-2",
              active
                ? "border-[color:hsl(var(--primary))] text-[color:hsl(var(--foreground))]"
                : "border-transparent text-[color:hsl(var(--muted-foreground))]",
            )}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
