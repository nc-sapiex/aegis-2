/**
 * The QA self-assessment framework (SDD M13): criteria grouped by standard,
 * seeded from src/data/seed/qa-framework.json. A cycle snapshots these into
 * QaSelfAssessment rows when it is created, so a later framework revision
 * never rewrites a cycle already under way.
 */
import frameworkJson from "@/data/seed/qa-framework.json";

export type QaFrameworkSource = "IIA" | "RBI";

export interface QaCriterion {
  code: string;
  reference: string;
  text: string;
}

export interface QaCriterionGroup {
  code: string;
  source: QaFrameworkSource;
  title: string;
  criteria: QaCriterion[];
}

export interface QaFramework {
  version: string;
  title: string;
  note: string;
  groups: QaCriterionGroup[];
}

export const QA_FRAMEWORK = frameworkJson as QaFramework;

export interface FlatQaCriterion extends QaCriterion {
  groupCode: string;
  groupTitle: string;
  source: QaFrameworkSource;
  sortOrder: number;
}

/** Every criterion in framework order, carrying its group. */
export function flattenFramework(
  framework: QaFramework = QA_FRAMEWORK,
): FlatQaCriterion[] {
  let sortOrder = 0;
  return framework.groups.flatMap((group) =>
    group.criteria.map((criterion) => ({
      ...criterion,
      groupCode: group.code,
      groupTitle: group.title,
      source: group.source,
      sortOrder: sortOrder++,
    })),
  );
}

/** Group code → title, for labelling stored rows. */
export function groupTitles(
  framework: QaFramework = QA_FRAMEWORK,
): Map<string, string> {
  return new Map(framework.groups.map((g) => [g.code, g.title]));
}

/** Criterion code → framework position, for ordering stored rows. */
export function criterionOrder(
  framework: QaFramework = QA_FRAMEWORK,
): Map<string, number> {
  return new Map(flattenFramework(framework).map((c) => [c.code, c.sortOrder]));
}
