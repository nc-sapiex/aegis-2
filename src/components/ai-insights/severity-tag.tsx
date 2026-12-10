import { cn } from "@/lib/utils";

type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

const INK: Record<Severity, string> = {
  CRITICAL: "text-destructive border-destructive",
  HIGH: "text-warning border-warning",
  MEDIUM: "text-foreground border-border-strong",
  LOW: "text-muted-foreground border-border-strong",
};

/** DESIGN.md Tag: 11px uppercase bordered box, semantic colour as ink only. */
export function SeverityTag({ severity }: { severity: Severity }) {
  return (
    <span
      className={cn(
        "inline-block rounded-[2px] border px-1 text-[11px] leading-4 tracking-[0.06em] uppercase",
        INK[severity],
      )}
    >
      {severity.toLowerCase()}
    </span>
  );
}
