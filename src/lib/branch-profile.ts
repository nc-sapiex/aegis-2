/**
 * Branch business lines: the profile fields that module applicability
 * predicates read (src/lib/module-applicability.ts), with the labels the UI
 * shows. Pure: values in, values out.
 *
 * Loan product tokens are the vocabulary of content pack library design §4;
 * a test checks every pack's `loanProducts` predicate against it.
 */

export type LoanProduct =
  | "HOUSING"
  | "GOLD"
  | "TERM"
  | "CC_OD"
  | "VEHICLE"
  | "PERSONAL"
  | "MSME"
  | "LAD"
  | "NFB";

export const LOAN_PRODUCTS: readonly { token: LoanProduct; label: string }[] = [
  { token: "HOUSING", label: "Housing" },
  { token: "GOLD", label: "Gold" },
  { token: "TERM", label: "Term loans" },
  { token: "CC_OD", label: "Cash credit / overdraft" },
  { token: "VEHICLE", label: "Vehicle" },
  { token: "PERSONAL", label: "Personal" },
  { token: "MSME", label: "MSME" },
  { token: "LAD", label: "Loans against deposits" },
  { token: "NFB", label: "Non-fund-based (guarantees and LCs)" },
];

export type BusinessLineFlag =
  "hasForex" | "hasCurrencyChest" | "hasGovtBusiness" | "hasLockers" | "hasAtm";

export const BUSINESS_LINE_FLAGS: readonly {
  field: BusinessLineFlag;
  label: string;
}[] = [
  { field: "hasForex", label: "Forex business" },
  { field: "hasCurrencyChest", label: "Currency chest" },
  { field: "hasGovtBusiness", label: "Government business" },
  { field: "hasLockers", label: "Safe deposit lockers" },
  { field: "hasAtm", label: "ATM" },
];

export type BusinessLines = Record<BusinessLineFlag, boolean> & {
  loanProducts: string[];
};

export function isLoanProduct(token: string): token is LoanProduct {
  return LOAN_PRODUCTS.some((p) => p.token === token);
}

/** De-duplicated, in LOAN_PRODUCTS order. */
export function normalizeLoanProducts(
  tokens: readonly LoanProduct[],
): LoanProduct[] {
  return LOAN_PRODUCTS.map((p) => p.token).filter((t) => tokens.includes(t));
}

export function describeBusinessLines(b: BusinessLines): {
  flags: string[];
  loanProducts: string[];
  unknown: string[];
} {
  return {
    flags: BUSINESS_LINE_FLAGS.filter((f) => b[f.field]).map((f) => f.label),
    loanProducts: LOAN_PRODUCTS.filter((p) =>
      b.loanProducts.includes(p.token),
    ).map((p) => p.label),
    unknown: b.loanProducts.filter((t) => !isLoanProduct(t)),
  };
}
