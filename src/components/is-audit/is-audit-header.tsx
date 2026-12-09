import { IsAuditNav } from "./is-audit-nav";

/** Page title (the one display line), a one-line purpose, and the section links. */
export function IsAuditHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <header className="space-y-3">
      <div>
        <h1 className="text-[27px]">{title}</h1>
        <p className="text-[13px] text-[color:hsl(var(--muted-foreground))]">
          {description}
        </p>
      </div>
      <IsAuditNav />
    </header>
  );
}
