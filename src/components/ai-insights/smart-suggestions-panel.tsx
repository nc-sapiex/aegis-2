"use client";

import * as React from "react";
import Link from "next/link";
import { getSmartSuggestions } from "@/actions/ai-insights/suggestions";
import type { SmartSuggestions } from "@/lib/smart-suggestion-engine";
import { formatDate } from "@/lib/utils";
import { SeverityTag } from "./severity-tag";

type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

interface SmartSuggestionsPanelProps {
  title: string;
  description: string;
  /** Rule-derived severity (RBIA register tick), when there is one. */
  priorSeverity?: Severity | null;
  /** Current severity in the form, to hide "Apply" when it already matches. */
  currentSeverity?: Severity | null;
  onApplySeverity?: (severity: Severity) => void;
  onApplyRecommendation?: (text: string) => void;
}

const DEBOUNCE_MS = 700;
const MIN_TEXT = 8;

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-muted-foreground text-[12.5px] font-medium tracking-[0.06em] uppercase">
      {children}
    </h3>
  );
}

/**
 * M11 smart-suggestions sidebar (SDD p.48). Shown beside observation entry
 * only when the ai_analytics flag is on and the user holds ai_insights:read;
 * the parent decides and does not render this otherwise. Suggestions are
 * never applied silently: severity and wording each have an explicit action.
 */
export function SmartSuggestionsPanel({
  title,
  description,
  priorSeverity = null,
  currentSeverity = null,
  onApplySeverity,
  onApplyRecommendation,
}: SmartSuggestionsPanelProps) {
  const [data, setData] = React.useState<SmartSuggestions | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();
  const requestId = React.useRef(0);

  const hasText = `${title} ${description}`.trim().length >= MIN_TEXT;

  React.useEffect(() => {
    if (!hasText && !priorSeverity) return;
    const id = ++requestId.current;
    const timer = setTimeout(() => {
      startTransition(async () => {
        const result = await getSmartSuggestions({
          title,
          description,
          priorSeverity,
        });
        if (id !== requestId.current) return; // a newer request superseded this
        if (result.success) {
          setData(result.data);
          setError(null);
        } else {
          setError(result.error);
        }
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [title, description, priorSeverity, hasText]);

  const visible = hasText || priorSeverity ? data : null;
  const severity = visible?.severity ?? null;

  return (
    <aside
      aria-label="Smart suggestions"
      data-testid="smart-suggestions"
      className="border-foreground space-y-4 border-t pt-3"
    >
      <div className="flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold">Suggestions</h2>
        <span
          aria-live="polite"
          className="text-muted-foreground text-[12.5px]"
        >
          {isPending ? "Updating…" : ""}
        </span>
      </div>

      {error && (
        <p className="text-destructive text-[12.5px]" role="status">
          {error}
        </p>
      )}

      {!visible && !error && (
        <p className="text-muted-foreground text-[13px]">
          Type a title and description to see similar past observations and a
          suggested severity.
        </p>
      )}

      {severity && (
        <section className="border-border space-y-1.5 border-t pt-3">
          <SectionLabel>Suggested severity</SectionLabel>
          <div className="flex items-center gap-2">
            <SeverityTag severity={severity.severity} />
            <span className="text-muted-foreground text-[12.5px] tabular-nums">
              {percent(severity.confidence)} of the evidence
            </span>
            {onApplySeverity && currentSeverity !== severity.severity && (
              <button
                type="button"
                onClick={() => onApplySeverity(severity.severity)}
                className="text-primary ml-auto text-[13px] underline underline-offset-2"
              >
                Apply
              </button>
            )}
          </div>
          <ul className="text-muted-foreground space-y-0.5 text-[12.5px]">
            {severity.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      {visible && (
        <section className="border-border space-y-2 border-t pt-3">
          <SectionLabel>Similar past observations</SectionLabel>
          {visible.similar.length === 0 ? (
            <p className="text-muted-foreground text-[12.5px]">
              No close match among past observations.
            </p>
          ) : (
            <ol className="divide-border divide-y">
              {visible.similar.map((s) => (
                <li key={s.id} className="space-y-1 py-2">
                  <Link
                    href={`/findings/${s.id}`}
                    target="_blank"
                    className="text-[13px] leading-snug underline-offset-2 hover:underline"
                  >
                    {s.title}
                  </Link>
                  <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] tabular-nums">
                    <SeverityTag severity={s.severity} />
                    {s.branchName && <span>{s.branchName}</span>}
                    <span>{formatDate(s.createdAt)}</span>
                    <span>{percent(s.similarity)} similar</span>
                  </div>
                  {s.circulars.length > 0 && (
                    <ul className="text-[12.5px]">
                      {s.circulars.map((c) => (
                        <li key={c.id}>
                          {c.url ? (
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary underline underline-offset-2"
                            >
                              {c.circularNumber}
                            </a>
                          ) : (
                            <span>{c.circularNumber}</span>
                          )}{" "}
                          <span className="text-muted-foreground">
                            {c.title}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {visible && visible.recommendedWording.length > 0 && (
        <section className="border-border space-y-2 border-t pt-3">
          <SectionLabel>Recommended wording</SectionLabel>
          <ul className="space-y-2">
            {visible.recommendedWording.map((w) => (
              <li key={w.fromObservationId} className="space-y-1">
                <p className="text-[13px] leading-snug">{w.text}</p>
                {onApplyRecommendation && (
                  <button
                    type="button"
                    onClick={() => onApplyRecommendation(w.text)}
                    className="text-primary text-[12.5px] underline underline-offset-2"
                  >
                    Use as recommendation
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {visible && visible.circulars.length > 0 && (
        <section className="border-border space-y-1.5 border-t pt-3">
          <SectionLabel>RBI circulars cited on similar findings</SectionLabel>
          <ul className="space-y-1 text-[12.5px]">
            {visible.circulars.map((c) => (
              <li key={c.id}>
                {c.url ? (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline underline-offset-2"
                  >
                    {c.circularNumber}
                  </a>
                ) : (
                  <span>{c.circularNumber}</span>
                )}{" "}
                <span className="text-muted-foreground">
                  {c.title} · cited {c.citedBy}×
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {visible && visible.emergingThemes.length > 0 && (
        <section className="border-border space-y-1.5 border-t pt-3">
          <SectionLabel>Emerging themes this cycle</SectionLabel>
          <ul className="space-y-1 text-[13px]">
            {visible.emergingThemes.map((t) => (
              <li key={t.term} className="flex items-baseline gap-2">
                <span>{t.term}</span>
                <span className="text-muted-foreground text-[12.5px] tabular-nums">
                  {t.recentCount} recent · {t.groupCount} branches
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
