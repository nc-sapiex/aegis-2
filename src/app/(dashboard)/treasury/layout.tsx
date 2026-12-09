import { TreasurySubnav } from "@/components/treasury/treasury-subnav";

/**
 * Treasury section frame: the sub-navigation only. No data is read here;
 * every page guards itself with requirePermission then requireFeature.
 */
export default function TreasuryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <TreasurySubnav />
      {children}
    </div>
  );
}
