import type { CertificationStatus } from "@/lib/treasury-certification";
import { StateWord } from "./state-word";

export function CertificationState({
  status,
}: {
  status: CertificationStatus;
}) {
  if (status === "REVIEWED")
    return <StateWord tone="ok">Reviewed by CAE</StateWord>;
  if (status === "CERTIFIED")
    return <StateWord tone="warning">Certified · review due</StateWord>;
  return <StateWord tone="muted">Draft</StateWord>;
}
