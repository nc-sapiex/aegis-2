import { cn } from "@/lib/utils";

export type RagValue = "GREEN" | "AMBER" | "RED" | null | undefined;

const LABEL: Record<"GREEN" | "AMBER" | "RED", string> = {
  GREEN: "Green",
  AMBER: "Amber",
  RED: "Red",
};

/**
 * DESIGN.md state word: 11px uppercase, semantic colour as ink only, never
 * a tinted background.
 */
export function RagWord({
  rag,
  empty = "Not reported",
  className,
}: {
  rag: RagValue;
  empty?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "text-[11px] tracking-[0.06em] uppercase",
        rag === "RED" && "text-[color:hsl(var(--destructive))]",
        rag === "AMBER" && "text-[color:hsl(var(--warning))]",
        rag === "GREEN" && "text-[color:hsl(var(--success))]",
        !rag && "text-[color:hsl(var(--muted-foreground))]",
        className,
      )}
    >
      {rag ? LABEL[rag] : empty}
    </span>
  );
}

/** Register table header cell. */
export const thClass =
  "border-b border-[color:hsl(var(--foreground))] pt-4 pb-1 pr-3 text-left text-[12px] font-normal tracking-[0.06em] text-[color:hsl(var(--muted-foreground))] uppercase";

/** Register table row rule. */
export const trClass = "border-b border-[color:hsl(var(--border))]";

export const mutedText = "text-[color:hsl(var(--muted-foreground))]";

export const linkClass =
  "text-[color:hsl(var(--primary))] underline underline-offset-2";

export const buttonClass =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] hover:bg-[color:hsl(var(--muted))] disabled:opacity-50";

export const primaryButtonClass =
  "rounded-[2px] bg-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary-foreground))] disabled:opacity-50";

export const inputClass =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1 text-[13px] tabular-nums";
