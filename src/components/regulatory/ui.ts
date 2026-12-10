/** Shared DESIGN.md token classes for the Regulatory Hub screens. */

export const ink = "text-[color:hsl(var(--foreground))]";
export const muted = "text-[color:hsl(var(--muted-foreground))]";

export const buttonPrimary =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";
export const buttonPlain =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const linkClass =
  "text-[color:hsl(var(--primary))] underline underline-offset-2";

export const fieldLabel =
  "block text-[12.5px] text-[color:hsl(var(--muted-foreground))]";
export const fieldInput =
  "mt-1 w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[14px] text-[color:hsl(var(--foreground))]";

export const tableHead =
  "border-b border-[color:hsl(var(--foreground))] text-left text-[12px] font-normal text-[color:hsl(var(--muted-foreground))]";
export const tableRow = "border-b border-[color:hsl(var(--border))] align-top";

export const stateWord = "text-[11px] uppercase tracking-[0.06em]";

const ATR_TONE: Record<string, string> = {
  DRAFT: "text-[color:hsl(var(--muted-foreground))]",
  UNDER_REVIEW: "text-[color:hsl(var(--warning))]",
  CAE_APPROVED: "text-[color:hsl(var(--primary))]",
  SUBMITTED: "text-[color:hsl(var(--primary))]",
  ACCEPTED: "text-[color:hsl(var(--success))]",
  REOPENED: "text-[color:hsl(var(--destructive))]",
};

export function atrTone(status: string): string {
  return ATR_TONE[status] ?? ATR_TONE.DRAFT;
}

export const destructiveInk = "text-[color:hsl(var(--destructive))]";

export function severityTagClass(severity: string): string {
  const tone =
    severity === "CRITICAL"
      ? "border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]"
      : "border-[color:hsl(var(--border-strong))] text-[color:hsl(var(--muted-foreground))]";
  return `inline-block rounded-[2px] border px-1 text-[11px] uppercase tracking-[0.06em] ${tone}`;
}
