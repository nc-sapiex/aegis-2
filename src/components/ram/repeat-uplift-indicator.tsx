"use client";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertTriangle } from "lucide-react";

interface RepeatUpliftIndicatorProps {
  applied: boolean;
  repeatCount: number;
  rawScore: number;
  adjustedScore: number;
}

export function RepeatUpliftIndicator({
  applied,
  repeatCount,
  rawScore,
  adjustedScore,
}: RepeatUpliftIndicatorProps) {
  if (!applied) return null;

  return (
    <Alert variant="destructive">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Control risk raised for repeat findings (1.5×)</AlertTitle>
      <AlertDescription>
        <p>
          {repeatCount} repeat finding{repeatCount !== 1 ? "s" : ""} detected
          from prior audits at this branch.
        </p>
        <p className="mt-1 text-sm tabular-nums">
          Control risk score: {rawScore.toFixed(2)} × 1.5, up to 5.00 ={" "}
          {adjustedScore.toFixed(2)}
        </p>
      </AlertDescription>
    </Alert>
  );
}
