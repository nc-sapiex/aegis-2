import { hasPermission, type Role } from "@/lib/permissions";
import { GovernanceNav, type GovernanceNavLink } from "./governance-nav";
import { g } from "./styles";

const LINKS: (GovernanceNavLink & {
  any: Parameters<typeof hasPermission>[1][];
})[] = [
  { href: "/governance", label: "ACB workspace", any: ["board:workspace"] },
  {
    href: "/governance/committees",
    label: "Committees",
    any: ["committee:read", "committee:manage"],
  },
  {
    href: "/governance/agenda",
    label: "Agenda builder",
    any: ["board:agenda"],
  },
  {
    href: "/governance/calendar",
    label: "Board review calendar",
    any: ["board:workspace", "board:reporting"],
  },
  {
    href: "/governance/policies",
    label: "Policy library",
    any: ["policy:read", "policy:manage"],
  },
];

/** Page title (one display line), lede, and the module's sub-navigation. */
export function GovernancePageHeader({
  roles,
  title,
  lede,
  actions,
}: {
  roles: Role[];
  title: string;
  lede?: string;
  actions?: React.ReactNode;
}) {
  const links = LINKS.filter((l) =>
    l.any.some((p) => hasPermission(roles, p)),
  ).map(({ href, label }) => ({ href, label }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[27px]">{title}</h1>
          {lede && <p className={g.meta}>{lede}</p>}
        </div>
        {actions && <div className="flex gap-3">{actions}</div>}
      </div>
      <GovernanceNav links={links} />
    </div>
  );
}
