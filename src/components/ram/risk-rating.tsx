import { isRiskRating, riskRatingLabel } from "@/lib/ram-risk-matrix";
import type { RiskRating as Rating } from "@/lib/ram-risk-matrix";
import { cn } from "@/lib/utils";

/**
 * DESIGN.md's warning and destructive inks. The --warning and --destructive
 * tokens in globals.css are lighter than the spec and fail AA as text on white.
 */
const INK: Record<Rating, string> = {
  LOW: "text-success",
  MEDIUM: "text-foreground",
  HIGH: "text-amber-700",
  VERY_HIGH: "text-red-700",
  EXTREMELY_HIGH: "text-red-700",
};

/** A branch's risk rating as a word in ink (DESIGN.md: no tinted state). */
export function RiskRating({
  rating,
  className,
}: {
  rating: string | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-semibold",
        isRiskRating(rating) && INK[rating],
        className,
      )}
    >
      {riskRatingLabel(rating)}
    </span>
  );
}
