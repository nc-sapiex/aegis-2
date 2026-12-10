/**
 * Quarterly treasury certification (RBIAS SDD v3.0 p. 62): the concurrent or
 * internal auditor certifies that reported investments are actually held, and
 * the CAE reviews the certificate.
 *
 *   DRAFT ──certify (auditor)──▶ CERTIFIED ──review (CAE)──▶ REVIEWED
 *     ▲                              │
 *     └──────return (CAE, remark)────┘
 *
 * Pure: no Prisma, no clock.
 */

import { hasPermission, type Role } from "./permissions";

export type CertificationStatus = "DRAFT" | "CERTIFIED" | "REVIEWED";
export type ChecklistAnswer = "YES" | "NO" | "NA";

export interface ChecklistItemDef {
  key: string;
  text: string;
}

// A type alias (not an interface) so it is assignable to Prisma JSON input.
export type ChecklistEntry = {
  key: string;
  answer: ChecklistAnswer | null;
  remark: string;
};

/** The standing checklist. Keys are stored; text may be reworded. */
export const CERTIFICATION_CHECKLIST: readonly ChecklistItemDef[] = [
  {
    key: "sgl_csgl_reconciled",
    text: "SGL and CSGL balances agree with the RBI / custodian statements as at quarter end, or every difference is explained.",
  },
  {
    key: "holdings_physically_held",
    text: "Investments reported in the quarter's returns are actually held by the bank; physical scrips were verified under dual custody.",
  },
  {
    key: "classification_correct",
    text: "Each security is classified HTM, AFS or HFT under the Board-approved policy; any shifting was Board-approved and within permitted limits.",
  },
  {
    key: "non_slr_within_cap",
    text: "Non-SLR investments are within the cap and meet the rating and prudential criteria.",
  },
  {
    key: "approved_brokers_only",
    text: "Deals were put through approved brokers only, each broker's share is within the limit, and no broker was used for inter-bank deals.",
  },
  {
    key: "deal_settlement_checked",
    text: "Deal tickets, confirmations and settlements were checked, with front office and back office kept separate.",
  },
  {
    key: "valuation_provisioning",
    text: "Valuation and depreciation follow RBI norms, and the provision is held in the books.",
  },
  {
    key: "interbank_within_limits",
    text: "Inter-bank exposures are within the single-bank, aggregate and UCB-to-UCB limits.",
  },
];

export function emptyChecklist(): ChecklistEntry[] {
  return CERTIFICATION_CHECKLIST.map((item) => ({
    key: item.key,
    answer: null,
    remark: "",
  }));
}

const ANSWERS: readonly ChecklistAnswer[] = ["YES", "NO", "NA"];

/**
 * Coerce stored JSON to the current checklist: unknown keys are dropped and
 * new items appear unanswered, so a rewording never loses an answer.
 */
export function normaliseChecklist(stored: unknown): ChecklistEntry[] {
  const byKey = new Map<string, ChecklistEntry>();
  if (Array.isArray(stored)) {
    for (const raw of stored) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      if (typeof r.key !== "string") continue;
      byKey.set(r.key, {
        key: r.key,
        answer: ANSWERS.includes(r.answer as ChecklistAnswer)
          ? (r.answer as ChecklistAnswer)
          : null,
        remark: typeof r.remark === "string" ? r.remark : "",
      });
    }
  }
  return CERTIFICATION_CHECKLIST.map(
    (item) =>
      byKey.get(item.key) ?? { key: item.key, answer: null, remark: "" },
  );
}

/** Problems that block certification; empty when it may be certified. */
export function checklistProblems(entries: ChecklistEntry[]): string[] {
  const problems: string[] = [];
  const byKey = new Map(entries.map((e) => [e.key, e]));
  for (const item of CERTIFICATION_CHECKLIST) {
    const entry = byKey.get(item.key);
    if (!entry?.answer) {
      problems.push(`Unanswered: ${item.text}`);
    } else if (entry.answer === "NO" && !entry.remark.trim()) {
      problems.push(`A "No" needs a remark: ${item.text}`);
    }
  }
  return problems;
}

export type CertificationTransition = "certify" | "review" | "return";

export interface CertificationSubject {
  status: CertificationStatus;
  certifiedById: string | null;
}

export type TransitionCheck = { ok: true } | { ok: false; reason: string };

/**
 * Who may move a certificate along an edge.
 *
 * - certify: treasury:certify, from DRAFT.
 * - review / return: the CAE (treasury:certify held through the CAE role),
 *   from CERTIFIED, and never the person who certified (maker-checker).
 */
export function checkCertificationTransition(
  transition: CertificationTransition,
  actor: { userId: string; roles: Role[] },
  subject: CertificationSubject,
): TransitionCheck {
  if (!hasPermission(actor.roles, "treasury:certify")) {
    return { ok: false, reason: "You cannot certify treasury investments." };
  }
  if (transition === "certify") {
    return subject.status === "DRAFT"
      ? { ok: true }
      : { ok: false, reason: "Only a draft certificate can be certified." };
  }
  if (!actor.roles.includes("CAE")) {
    return { ok: false, reason: "Only the CAE reviews a certificate." };
  }
  if (subject.status !== "CERTIFIED") {
    return {
      ok: false,
      reason: "Only a certified certificate can be reviewed.",
    };
  }
  if (subject.certifiedById === actor.userId) {
    return {
      ok: false,
      reason: "The person who certified cannot also review.",
    };
  }
  return { ok: true };
}

export function nextStatus(
  transition: CertificationTransition,
): CertificationStatus {
  if (transition === "certify") return "CERTIFIED";
  if (transition === "review") return "REVIEWED";
  return "DRAFT";
}
