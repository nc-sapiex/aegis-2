import Link from "next/link";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/concurrent-audit", label: "Overview", manage: false },
  { href: "/concurrent-audit/reports", label: "Monthly report", manage: false },
  { href: "/concurrent-audit/assignments", label: "Assignments", manage: true },
  {
    href: "/concurrent-audit/templates",
    label: "Scope templates",
    manage: true,
  },
];

/** Section links under the page title: underlined text, current one in ink. */
export function ConcurrentAuditNav({
  current,
  canManage,
}: {
  current: string;
  canManage: boolean;
}) {
  return (
    <nav
      aria-label="Concurrent audit"
      className="flex flex-wrap gap-4 text-[13px]"
    >
      {LINKS.filter((l) => canManage || !l.manage).map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={current === l.href ? "page" : undefined}
          className={cn(
            "underline underline-offset-4",
            current === l.href
              ? "text-[color:var(--foreground)] decoration-2"
              : "text-[color:var(--primary)]",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
