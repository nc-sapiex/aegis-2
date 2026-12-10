/**
 * Bulk entry of an inspection report's paras (SDD M19).
 *
 * Accepts text pasted from a spreadsheet or typed by hand: one para per line,
 * columns separated by a tab or "|":
 *
 *   para no | risk category | severity | observation text
 *
 * A first line whose first cell mentions "para" is treated as a header.
 * Severity accepts the SDD words (critical / major / minor / procedural) as
 * well as the platform's four. Pure: text in, rows and errors out.
 */

import {
  normalizeRiskCategory,
  SEVERITY_ALIASES,
  REGULATORY_RISK_CATEGORIES,
  type RegulatoryRiskCategory,
  type RegulatorySeverity,
} from "./regulatory-hub";

export const MAX_BULK_PARAS = 500;

export interface ParsedPara {
  line: number;
  paraNo: string;
  riskCategory: RegulatoryRiskCategory | null;
  severity: RegulatorySeverity;
  description: string;
}

export interface BulkParseError {
  line: number;
  message: string;
}

export interface BulkParseResult {
  rows: ParsedPara[];
  errors: BulkParseError[];
}

function splitCells(line: string): string[] {
  const delimiter = line.includes("\t") ? "\t" : "|";
  return line.split(delimiter).map((c) => c.trim());
}

export function parseBulkParas(text: string): BulkParseResult {
  const rows: ParsedPara[] = [];
  const errors: BulkParseError[] = [];
  const seen = new Map<string, number>();

  const lines = text.replace(/\r\n?/g, "\n").split("\n");

  lines.forEach((raw, index) => {
    const line = index + 1;
    if (!raw.trim()) return;

    const cells = splitCells(raw);
    if (rows.length === 0 && errors.length === 0 && /para/i.test(cells[0])) {
      return; // header row
    }

    if (cells.length < 4) {
      errors.push({
        line,
        message:
          "Expected four columns: para no, risk category, severity, observation.",
      });
      return;
    }

    const [paraNo, categoryRaw, severityRaw, ...rest] = cells;
    const description = rest.join(" ").trim();

    if (!paraNo) {
      errors.push({ line, message: "Para number is missing." });
      return;
    }
    if (paraNo.length > 20) {
      errors.push({
        line,
        message: "Para number is longer than 20 characters.",
      });
      return;
    }

    const severity = SEVERITY_ALIASES[severityRaw.toUpperCase()];
    if (!severity) {
      errors.push({
        line,
        message: `Severity "${severityRaw}" is not one of critical, major, minor, procedural, high, medium, low.`,
      });
      return;
    }

    let riskCategory: RegulatoryRiskCategory | null = null;
    if (categoryRaw) {
      riskCategory = normalizeRiskCategory(categoryRaw);
      if (!riskCategory) {
        errors.push({
          line,
          message: `Risk category "${categoryRaw}" is not recognised. Use one of: ${REGULATORY_RISK_CATEGORIES.join(", ")}.`,
        });
        return;
      }
    }

    if (description.length < 10) {
      errors.push({
        line,
        message: "Observation text must be at least 10 characters.",
      });
      return;
    }

    const key = paraNo.toLowerCase();
    const firstLine = seen.get(key);
    if (firstLine !== undefined) {
      errors.push({
        line,
        message: `Para ${paraNo} already appears on line ${firstLine}.`,
      });
      return;
    }
    seen.set(key, line);

    rows.push({ line, paraNo, riskCategory, severity, description });
  });

  if (rows.length > MAX_BULK_PARAS) {
    errors.push({
      line: rows[MAX_BULK_PARAS].line,
      message: `At most ${MAX_BULK_PARAS} paras can be entered at once.`,
    });
  }

  return { rows, errors };
}
