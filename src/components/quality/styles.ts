/** Shared class strings for the quality pages (DESIGN.md tokens only). */
export const q = {
  muted: "text-[color:hsl(var(--muted-foreground))]",
  rule: "border-[color:hsl(var(--border))]",
  ink: "border-[color:hsl(var(--foreground))]",
  sectionTitle:
    "border-t border-[color:hsl(var(--foreground))] pt-2 text-[17px] font-semibold",
  th: "border-b border-[color:hsl(var(--foreground))] py-2 pr-3 text-left text-[12px] font-medium text-[color:hsl(var(--muted-foreground))]",
  td: "border-b border-[color:hsl(var(--border))] py-2.5 pr-3 align-top text-[13px]",
  stateWord: "text-[11px] font-medium tracking-[0.06em] uppercase",
  control:
    "rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]",
  button:
    "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40",
  primaryButton:
    "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40",
  link: "text-[13px] text-[color:hsl(var(--primary))] underline underline-offset-2",
  label: "text-[12.5px] text-[color:hsl(var(--muted-foreground))]",
  success: "text-[color:hsl(var(--success))]",
  warning: "text-[color:hsl(var(--warning))]",
  destructive: "text-[color:hsl(var(--destructive))]",
} as const;
