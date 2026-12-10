"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/is-audit", label: "Applications" },
  { href: "/is-audit/checklists", label: "Checklists" },
  { href: "/is-audit/vendors", label: "Vendor risk" },
  { href: "/is-audit/dr-drills", label: "DR drills" },
  { href: "/is-audit/gap-analysis", label: "Gap analysis" },
];

export function IsAuditNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="IS audit sections"
      className="flex flex-wrap gap-5 border-b border-[color:hsl(var(--border))] text-[13px]"
    >
      {LINKS.map((link) => {
        const active =
          link.href === "/is-audit"
            ? pathname === "/is-audit"
            : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 py-2",
              active
                ? "border-[color:hsl(var(--primary))] text-[color:hsl(var(--foreground))]"
                : "border-transparent text-[color:hsl(var(--muted-foreground))]",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
