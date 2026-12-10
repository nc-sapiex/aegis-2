/**
 * Class strings for the governance pages, from DESIGN.md tokens: ink and
 * rules on white, 2px radius, one accent, semantic colour as ink only.
 */
export const g = {
  muted: "text-[color:hsl(var(--muted-foreground))]",
  meta: "text-[13px] text-[color:hsl(var(--muted-foreground))]",
  sectionTitle:
    "border-t border-[color:hsl(var(--foreground))] pt-2 text-[16px] font-semibold",
  label: "block text-[12.5px] text-[color:hsl(var(--muted-foreground))]",
  input:
    "mt-1 w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px] text-[color:hsl(var(--foreground))]",
  button:
    "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40",
  primary:
    "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40",
  link: "text-[color:hsl(var(--primary))] underline underline-offset-2",
  table: "w-full border-collapse text-[13px] tabular-nums",
  th: "border-b border-[color:hsl(var(--foreground))] px-1.5 py-2 text-left text-[12px] font-normal text-[color:hsl(var(--muted-foreground))]",
  td: "border-b border-[color:hsl(var(--border))] px-1.5 py-2.5 align-top",
  word: "text-[11px] uppercase tracking-[0.06em]",
} as const;

export type Tone = "muted" | "warning" | "destructive" | "success" | "primary";

export const toneClass: Record<Tone, string> = {
  muted: "text-[color:hsl(var(--muted-foreground))]",
  warning: "text-[color:hsl(var(--warning))]",
  destructive: "text-[color:hsl(var(--destructive))]",
  success: "text-[color:hsl(var(--success))]",
  primary: "text-[color:hsl(var(--primary))]",
};
