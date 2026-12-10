import { cn } from "@/lib/utils";

export type StateTone = "ok" | "breach" | "warning" | "muted";

const TONE: Record<StateTone, string> = {
  ok: "text-[color:hsl(var(--success))]",
  breach: "text-[color:hsl(var(--destructive))]",
  warning: "text-[color:hsl(var(--warning))]",
  muted: "text-[color:hsl(var(--muted-foreground))]",
};

/** DESIGN.md state word: 11px uppercase ink, never a tinted background. */
export function StateWord({
  tone,
  children,
}: {
  tone: StateTone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "text-[11px] font-semibold tracking-[0.06em] uppercase",
        TONE[tone],
      )}
    >
      {children}
    </span>
  );
}
