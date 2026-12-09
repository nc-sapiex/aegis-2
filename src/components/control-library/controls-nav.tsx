import Link from "next/link";
import { cn } from "@/lib/utils";

/** Library | Effectiveness switch for the /controls pages. */
export function ControlsNav({
  current,
}: {
  current: "library" | "effectiveness";
}) {
  const tabs = [
    { key: "library", label: "Library", href: "/controls" },
    {
      key: "effectiveness",
      label: "Effectiveness",
      href: "/controls/effectiveness",
    },
  ] as const;
  return (
    <nav
      aria-label="Control library sections"
      className="flex gap-4 border-b border-[color:hsl(var(--border))]"
    >
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={current === t.key ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-1 py-2 text-[13px]",
            current === t.key
              ? "border-[color:hsl(var(--primary))] text-[color:hsl(var(--primary))]"
              : "border-transparent text-[color:hsl(var(--muted-foreground))] hover:text-[color:hsl(var(--foreground))]",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
