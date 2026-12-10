/**
 * Class names for the issues module, after DESIGN.md: ink rules, bordered
 * 2px controls, 11px uppercase tags and state words, semantic colour as ink
 * only, tabular numbers.
 */

export const muted = "text-[color:hsl(var(--muted-foreground))]";
export const ink = "text-[color:hsl(var(--foreground))]";

export const pageTitle = "text-[27px]"; // h1 carries DM Serif (globals.css)
export const meta = `text-[13px] ${muted}`;

/** Register: ink top rule, row rules in --border. */
export const register =
  "w-full border-t border-[color:hsl(var(--foreground))] text-[13px] tabular-nums";
export const registerHead = `border-b border-[color:hsl(var(--foreground))] text-left text-[12px] font-normal ${muted}`;
export const registerRow = "border-b border-[color:hsl(var(--border))]";
export const cell = "px-1.5 py-2.5 align-top";

export const sectionTitle =
  "border-t border-[color:hsl(var(--foreground))] pt-2 text-[16px] font-semibold";

export const button =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const primaryButton =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";
export const link =
  "text-[color:hsl(var(--primary))] underline underline-offset-2";

export const input =
  "w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const label = `block text-[12.5px] ${muted}`;

export const tag =
  "inline-block rounded-[2px] border px-1.5 py-px text-[11px] uppercase tracking-[0.06em]";

export function severityTag(severity: string): string {
  if (severity === "CRITICAL")
    return `${tag} border-[color:hsl(var(--destructive))] text-[color:hsl(var(--destructive))]`;
  if (severity === "HIGH")
    return `${tag} border-[color:hsl(var(--warning))] text-[color:hsl(var(--warning))]`;
  return `${tag} border-[color:hsl(var(--border-strong))] ${muted}`;
}

export const stateWord = "text-[11px] uppercase tracking-[0.06em]";

export function statusWord(status: string): string {
  if (status === "CLOSED")
    return `${stateWord} text-[color:hsl(var(--success))]`;
  if (status === "ACCEPTED_RISK")
    return `${stateWord} text-[color:hsl(var(--warning))]`;
  if (status === "PARTIALLY_CLOSED") return `${stateWord} ${ink}`;
  return `${stateWord} ${muted}`;
}

export const overdueWord = `${stateWord} text-[color:hsl(var(--destructive))]`;
