import { formatAmount } from "@/lib/format-amount";
import type { MetricUnit } from "@/lib/risk-mis-engine";

export function formatMetricValue(
  unit: MetricUnit,
  value: number | null | undefined,
): string {
  if (value == null) return "—";
  switch (unit) {
    case "PERCENT":
      return `${value.toFixed(2)}%`;
    case "AMOUNT":
      return formatAmount(value);
    case "COUNT":
      return value.toLocaleString("en-IN");
    case "YEARS":
      return `${value.toFixed(2)} years`;
  }
}
