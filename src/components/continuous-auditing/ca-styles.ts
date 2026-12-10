/**
 * Class strings for the continuous-auditing pages (DESIGN.md tokens).
 * A plain module, not "use client": server pages import these values, and a
 * client module's exports reach the server only as client references.
 */
export const HEADER_CELL =
  "py-2 pr-3 text-left text-[12px] font-normal uppercase tracking-[0.06em] text-[color:hsl(var(--muted-foreground))]";
export const CELL = "py-2 pr-3 align-top text-[13px]";
export const FIELD_LABEL = "block text-[13px]";
export const FIELD_INPUT =
  "mt-1 block w-full rounded-[2px] border border-[color:hsl(var(--border-strong))] bg-[color:hsl(var(--background))] px-2 py-1.5 text-[13px]";
export const BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--border-strong))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--foreground))] disabled:opacity-40";
export const PRIMARY_BUTTON =
  "rounded-[2px] border border-[color:hsl(var(--primary))] px-3 py-1.5 text-[13px] text-[color:hsl(var(--primary))] disabled:opacity-40";
export const MUTED = "text-[color:hsl(var(--muted-foreground))]";
