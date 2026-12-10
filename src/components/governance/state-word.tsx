import { cn } from "@/lib/utils";
import { g, toneClass, type Tone } from "./styles";

/** DESIGN.md state word: 11px uppercase, semantic colour as ink only. */
export function StateWord({
  tone,
  children,
}: {
  tone: Tone;
  children: React.ReactNode;
}) {
  return <span className={cn(g.word, toneClass[tone])}>{children}</span>;
}

export const REVIEW_TONE: Record<string, { tone: Tone; word: string }> = {
  COMPLETED: { tone: "success", word: "Placed" },
  OVERDUE: { tone: "destructive", word: "Overdue" },
  DUE_SOON: { tone: "warning", word: "Due soon" },
  UPCOMING: { tone: "muted", word: "Upcoming" },
};

export const POLICY_TONE: Record<string, { tone: Tone; word: string }> = {
  CURRENT: { tone: "success", word: "Current" },
  DUE_SOON: { tone: "warning", word: "Review due" },
  OVERDUE: { tone: "destructive", word: "Review overdue" },
  NOT_SET: { tone: "muted", word: "No review date" },
};
