import type {
  CounterpartyInput,
  ExposureInput,
} from "@/actions/treasury/interbank";

/** Display labels shared by server pages and client panels. */
export const BANK_TYPE_LABELS: Record<CounterpartyInput["bankType"], string> = {
  COMMERCIAL: "Commercial bank",
  UCB: "Urban co-operative bank",
  STCB_DCCB: "State / district co-operative bank",
  SFB: "Small finance bank",
  OTHER: "Other",
};

export const EXPOSURE_TYPE_LABELS: Record<
  ExposureInput["exposureType"],
  string
> = {
  TERM_DEPOSIT: "Term deposit",
  CALL_NOTICE: "Call / notice money",
  CD: "Certificate of deposit",
  OTHER: "Other",
};
