/**
 * Seeded continuous-auditing rule packs, one per SDD M10 rule category
 * (credit, cash, KYC/AML, NPA early warning, operational, staff).
 *
 * Pure data. "Install pack" upserts these into CaRule by (tenant, code);
 * a bank may then retune severity, thresholds or switch rules off. Amounts
 * are rupees. Thresholds are starting points for a UCB, not RBI limits —
 * each bank's board-approved policy sets its own.
 */
import type { CaDomain } from "./ca-data-schemas";
import type { CaRuleDefinition } from "./ca-rule-engine";

export type CaRuleCategory =
  "CREDIT" | "CASH" | "KYC_AML" | "NPA" | "OPERATIONAL" | "STAFF";

export type CaSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface CaPackRule {
  code: string;
  name: string;
  description: string;
  domain: CaDomain;
  severity: CaSeverity;
  definition: CaRuleDefinition;
}

export interface CaRulePack {
  code: string;
  version: number;
  name: string;
  category: CaRuleCategory;
  rules: CaPackRule[];
}

const NPA_CLASSES = ["SUBSTANDARD", "DOUBTFUL", "LOSS"];

export const CA_RULE_PACKS: CaRulePack[] = [
  {
    code: "credit",
    version: 1,
    name: "Credit anomalies",
    category: "CREDIT",
    rules: [
      {
        code: "CR-01",
        name: "Sanction exceeds delegated authority",
        description:
          "Sanctioned amount is above the sanctioning authority's delegated limit.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "gt",
            field: "sanctionAmount",
            valueField: "sanctionAuthorityLimit",
          },
        },
      },
      {
        code: "CR-02",
        name: "Incomplete loan documentation",
        description: "The documentation-complete flag is No for the loan.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: { op: "eq", field: "documentationComplete", value: false },
        },
      },
      {
        code: "CR-03",
        name: "Disbursed more than sanctioned",
        description: "Disbursed amount is above the sanctioned amount.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "gt",
            field: "disbursedAmount",
            valueField: "sanctionAmount",
          },
        },
      },
      {
        code: "CR-04",
        name: "EMI debited with no loan in the master",
        description:
          "An EMI transaction posts to an account the latest loan upload does not contain.",
        domain: "TRANSACTIONS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "txnType", value: "EMI" },
              {
                op: "notInLookup",
                field: "accountNo",
                lookup: "LOANS.accountNo",
              },
            ],
          },
        },
      },
    ],
  },
  {
    code: "cash",
    version: 1,
    name: "Cash irregularities",
    category: "CASH",
    rules: [
      {
        code: "CA-01",
        name: "Same-day split cash deposits",
        description:
          "Two or more cash credits to one account on one day, each under ₹50,000, together ₹50,000 or more (structuring around the PAN threshold).",
        domain: "TRANSACTIONS",
        severity: "HIGH",
        definition: {
          kind: "split",
          where: {
            op: "all",
            conditions: [
              { op: "eq", field: "channel", value: "CASH" },
              { op: "eq", field: "txnType", value: "CREDIT" },
            ],
          },
          groupBy: ["accountNo"],
          dateField: "txnDate",
          amountField: "amount",
          threshold: 50000,
          minCount: 2,
        },
      },
      {
        code: "CA-02",
        name: "Cash deposit just below the CTR threshold",
        description:
          "A single cash credit between ₹9,50,000 and ₹9,99,999, just under the ₹10 lakh cash transaction report threshold.",
        domain: "TRANSACTIONS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "channel", value: "CASH" },
              { op: "eq", field: "txnType", value: "CREDIT" },
              { op: "between", field: "amount", min: 950000, max: 999999.99 },
            ],
          },
        },
      },
      {
        code: "CA-03",
        name: "Cash over retention limit on 3 or more days",
        description:
          "A branch's closing cash balance exceeded its retention limit on three or more days in the dataset.",
        domain: "GL",
        severity: "HIGH",
        definition: {
          kind: "duplicate",
          where: {
            op: "all",
            conditions: [
              { op: "eq", field: "entryType", value: "CASH_BALANCE" },
              { op: "gt", field: "amount", valueField: "retentionLimit" },
            ],
          },
          keys: ["branchCode"],
          minCount: 3,
        },
      },
      {
        code: "CA-04",
        name: "Round-amount cash transaction",
        description:
          "A cash transaction of ₹2,00,000 or more in an exact multiple of ₹50,000.",
        domain: "TRANSACTIONS",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "channel", value: "CASH" },
              {
                op: "roundAmount",
                field: "amount",
                multiple: 50000,
                min: 200000,
              },
            ],
          },
        },
      },
    ],
  },
  {
    code: "kyc-aml",
    version: 1,
    name: "KYC/AML red flags",
    category: "KYC_AML",
    rules: [
      {
        code: "KY-01",
        name: "Same PAN on several customer IDs",
        description: "One PAN appears on two or more customer records.",
        domain: "KYC",
        severity: "CRITICAL",
        definition: { kind: "duplicate", keys: ["pan"], minCount: 2 },
      },
      {
        code: "KY-02",
        name: "PEP without enhanced due diligence",
        description:
          "A politically exposed person whose enhanced due diligence is not recorded as completed.",
        domain: "KYC",
        severity: "CRITICAL",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "isPep", value: true },
              {
                op: "not",
                condition: { op: "eq", field: "eddCompleted", value: true },
              },
            ],
          },
        },
      },
      {
        code: "KY-03",
        name: "High-risk customer KYC overdue",
        description:
          "A high-risk customer whose KYC was last updated more than two years before the data date.",
        domain: "KYC",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "riskCategory", value: "HIGH" },
              {
                op: "any",
                conditions: [
                  { op: "blank", field: "kycUpdatedDate" },
                  {
                    op: "dateGap",
                    from: "kycUpdatedDate",
                    cmp: "gt",
                    days: 730,
                  },
                ],
              },
            ],
          },
        },
      },
      {
        code: "KY-04",
        name: "Dormant account reactivated with a large balance",
        description:
          "A dormant or inoperative account with a transaction in the last 30 days and a balance of ₹2,00,000 or more.",
        domain: "DEPOSITS",
        severity: "CRITICAL",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "in", field: "status", values: ["DORMANT", "INOPERATIVE"] },
              { op: "dateGap", from: "lastTxnDate", cmp: "lte", days: 30 },
              { op: "gte", field: "balance", value: 200000 },
            ],
          },
        },
      },
    ],
  },
  {
    code: "npa",
    version: 1,
    name: "NPA early warning",
    category: "NPA",
    rules: [
      {
        code: "NP-01",
        name: "SMA-1 not migrated despite DPD breach",
        description: "Classified SMA-1 with more than 60 days past due.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "assetClass", value: "SMA1" },
              { op: "gt", field: "dpd", value: 60 },
            ],
          },
        },
      },
      {
        code: "NP-02",
        name: "Overdue beyond 90 days but not classified NPA",
        description:
          "More than 90 days past due while still classified Standard or SMA.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "notIn", field: "assetClass", values: NPA_CLASSES },
              { op: "gt", field: "dpd", value: 90 },
            ],
          },
        },
      },
      {
        code: "NP-03",
        name: "Provision shortfall",
        description: "Provision held is below the provision required.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "lt",
            field: "provisionHeld",
            valueField: "provisionRequired",
          },
        },
      },
      {
        code: "NP-04",
        name: "Recovery suit not filed",
        description:
          "A doubtful or loss account more than 365 days past due with no suit filed.",
        domain: "LOANS",
        severity: "HIGH",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "in", field: "assetClass", values: ["DOUBTFUL", "LOSS"] },
              { op: "gt", field: "dpd", value: 365 },
              { op: "blank", field: "suitFiledDate" },
            ],
          },
        },
      },
    ],
  },
  {
    code: "operational",
    version: 1,
    name: "Operational gaps",
    category: "OPERATIONAL",
    rules: [
      {
        code: "OP-01",
        name: "Suspense balance aged over 30 days",
        description:
          "A suspense or sundry entry still outstanding more than 30 days after it was booked.",
        domain: "GL",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "in", field: "entryType", values: ["SUSPENSE", "SUNDRY"] },
              { op: "neq", field: "amount", value: 0 },
              { op: "dateGap", from: "entryDate", cmp: "gt", days: 30 },
            ],
          },
        },
      },
      {
        code: "OP-02",
        name: "Reversal without supervisor approval",
        description: "A reversed entry with no approver recorded.",
        domain: "GL",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "reversed", value: true },
              { op: "blank", field: "approvedBy" },
            ],
          },
        },
      },
      {
        code: "OP-03",
        name: "Inter-branch entry unreconciled over 15 days",
        description:
          "An inter-branch entry not reconciled more than 15 days after booking.",
        domain: "GL",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              { op: "eq", field: "entryType", value: "INTER_BRANCH" },
              {
                op: "not",
                condition: { op: "eq", field: "reconciled", value: true },
              },
              { op: "dateGap", from: "entryDate", cmp: "gt", days: 15 },
            ],
          },
        },
      },
    ],
  },
  {
    code: "staff",
    version: 1,
    name: "Staff-related",
    category: "STAFF",
    rules: [
      {
        code: "ST-01",
        name: "Same user as maker and checker",
        description: "The maker and checker of a transaction are one user.",
        domain: "TRANSACTIONS",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: { op: "eq", field: "makerId", valueField: "checkerId" },
        },
      },
      {
        code: "ST-02",
        name: "High-value transaction in a staff account",
        description:
          "A transaction of ₹1,00,000 or more in an account the latest staff upload lists as a staff account.",
        domain: "TRANSACTIONS",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              {
                op: "inLookup",
                field: "accountNo",
                lookup: "STAFF.accountNo",
              },
              { op: "gte", field: "amount", value: 100000 },
            ],
          },
        },
      },
      {
        code: "ST-03",
        name: "High-value transaction after hours",
        description:
          "A transaction of ₹1,00,000 or more posted before 09:00 or from 18:00.",
        domain: "TRANSACTIONS",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: {
            op: "all",
            conditions: [
              {
                op: "afterHours",
                field: "txnTime",
                start: "09:00",
                end: "18:00",
              },
              { op: "gte", field: "amount", value: 100000 },
            ],
          },
        },
      },
      {
        code: "ST-04",
        name: "Excessive override usage",
        description: "One maker used overrides on 10 or more transactions.",
        domain: "TRANSACTIONS",
        severity: "MEDIUM",
        definition: {
          kind: "duplicate",
          where: { op: "eq", field: "overrideUsed", value: true },
          keys: ["makerId"],
          minCount: 10,
        },
      },
      {
        code: "ST-05",
        name: "Staff not rotated in over 3 years",
        description:
          "A staff member posted at the same branch for more than three years.",
        domain: "STAFF",
        severity: "MEDIUM",
        definition: {
          kind: "row",
          when: { op: "dateGap", from: "postingDate", cmp: "gt", days: 1095 },
        },
      },
    ],
  },
];

export function findRulePack(code: string): CaRulePack | undefined {
  return CA_RULE_PACKS.find((p) => p.code === code);
}
