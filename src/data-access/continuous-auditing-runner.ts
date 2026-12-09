import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prismaForTenant } from "@/lib/prisma";
import { withAuditedMutation } from "./audited-mutation";
import { createInAppNotifications } from "./in-app-notifications";
import type { Actor } from "@/lib/session-context";
import { Role, hasPermission } from "@/lib/permissions";
import {
  CA_DOMAIN_SCHEMAS,
  CA_DOMAINS,
  validateDataset,
  type CaDomain,
  type CaRow,
  type DataQualityReport,
} from "@/lib/ca-data-schemas";
import type { CaDataBatch } from "@/lib/ca-data-source";
import {
  CaRuleDefinitionSchema,
  buildLookup,
  evaluateRule,
  referencedLookups,
  type EngineRow,
} from "@/lib/ca-rule-engine";

/**
 * Continuous auditing write paths shared by the server actions and the
 * scheduled job: ingest a data batch, and run every active rule.
 *
 * Bulk row inserts and row reads run on prismaForTenant outside the audited
 * transaction (CaDataRow is bulk data, not audited, and an interactive
 * transaction's default 5s timeout would not survive 50k rows). Everything
 * the audit trail should carry — the upload, the run, each exception, the
 * notifications — commits inside withAuditedMutation on its `tx`.
 */

export const CA_MAX_ROWS_PER_UPLOAD = 50_000;
const INSERT_CHUNK = 1_000;

function assertTenant(rows: { tenantId: string }[], tenantId: string) {
  for (const row of rows) {
    if (row.tenantId !== tenantId) {
      throw new Error("Data isolation violation detected");
    }
  }
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ─── Ingestion ───────────────────────────────────────────────────────────────

export type IngestResult = {
  uploadId: string;
  report: DataQualityReport;
};

/**
 * Validate a batch against its domain schema and store the upload, its
 * quality report and its valid rows. A file missing required columns is
 * still recorded (with zero rows) so the rejection is on the register.
 */
export async function ingestCaBatch(
  actor: Actor,
  batch: CaDataBatch,
  uploadedById: string | null,
): Promise<IngestResult> {
  const tenantId = actor.tenantId;
  if (batch.rows.length > CA_MAX_ROWS_PER_UPLOAD) {
    throw new Error(
      `A dataset may hold at most ${CA_MAX_ROWS_PER_UPLOAD.toLocaleString("en-IN")} rows; split the file.`,
    );
  }

  const { report, rows } = validateDataset(
    CA_DOMAIN_SCHEMAS[batch.domain],
    batch.headers,
    batch.rows,
  );

  const upload = await withAuditedMutation(actor, "ca_data.uploaded", (tx) =>
    tx.caDataUpload.create({
      data: {
        tenantId,
        domain: batch.domain,
        sourceKind: batch.sourceKind,
        fileName: batch.fileName,
        asOfDate: new Date(`${batch.asOfDate}T00:00:00.000Z`),
        totalRows: report.totalRows,
        validRows: report.validRows,
        qualityReport: report as unknown as Prisma.InputJsonValue,
        uploadedById,
      },
      select: { id: true },
    }),
  );

  try {
    const db = prismaForTenant(tenantId);
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      await db.caDataRow.createMany({
        data: rows.slice(i, i + INSERT_CHUNK).map((r) => ({
          tenantId,
          uploadId: upload.id,
          rowNumber: r.rowNumber,
          rowKey: r.rowKey,
          branchCode: r.branchCode,
          data: r.data as Prisma.InputJsonValue,
        })),
      });
    }
  } catch (error) {
    // Never leave an upload claiming rows it does not hold.
    await withAuditedMutation(actor, "ca_data.upload_failed", (tx) =>
      tx.caDataUpload.deleteMany({ where: { id: upload.id, tenantId } }),
    );
    throw error;
  }

  return { uploadId: upload.id, report };
}

// ─── Rule run ────────────────────────────────────────────────────────────────

export type RuleRunOutcome = {
  runId: string;
  rulesEvaluated: number;
  matches: number;
  exceptionsCreated: number;
  newHighOrCritical: number;
};

type LatestUpload = { id: string; asOfDate: Date; validRows: number };

async function latestUploads(
  tenantId: string,
): Promise<Map<CaDomain, LatestUpload>> {
  const db = prismaForTenant(tenantId);
  const out = new Map<CaDomain, LatestUpload>();
  for (const domain of CA_DOMAINS) {
    const upload = await db.caDataUpload.findFirst({
      where: { tenantId, domain, validRows: { gt: 0 } },
      orderBy: [{ asOfDate: "desc" }, { createdAt: "desc" }],
      select: { id: true, tenantId: true, asOfDate: true, validRows: true },
    });
    if (upload) {
      assertTenant([upload], tenantId);
      out.set(domain, upload);
    }
  }
  return out;
}

async function loadRows(
  tenantId: string,
  uploadId: string,
): Promise<EngineRow[]> {
  const rows = await prismaForTenant(tenantId).caDataRow.findMany({
    where: { tenantId, uploadId },
    orderBy: { rowNumber: "asc" },
    select: { tenantId: true, rowKey: true, branchCode: true, data: true },
  });
  assertTenant(rows, tenantId);
  return rows.map((r) => ({
    rowKey: r.rowKey,
    branchCode: r.branchCode,
    data: r.data as CaRow,
  }));
}

/** Holders of a permission, as roles, for notification targeting. */
function rolesWith(permission: "ca:manage" | "ca:triage"): Role[] {
  return Object.values(Role).filter((r) => hasPermission([r], permission));
}

/**
 * Evaluate every active rule against the latest upload of its domain and
 * record new exceptions. Idempotent over unchanged data: an exception whose
 * (rule, fingerprint) already exists is left as it is, whatever its status.
 */
export async function executeCaRuleRun(
  actor: Actor,
  trigger: "MANUAL" | "SCHEDULED",
): Promise<RuleRunOutcome> {
  const tenantId = actor.tenantId;
  const db = prismaForTenant(tenantId);

  const rules = await db.caRule.findMany({
    where: { tenantId, isActive: true },
    orderBy: { code: "asc" },
  });
  assertTenant(rules, tenantId);

  const uploads = await latestUploads(tenantId);
  const rowCache = new Map<string, EngineRow[]>();
  const rowsFor = async (uploadId: string) => {
    const cached = rowCache.get(uploadId);
    if (cached) return cached;
    const loaded = await loadRows(tenantId, uploadId);
    rowCache.set(uploadId, loaded);
    return loaded;
  };

  type Pending = {
    ruleId: string;
    severity: (typeof rules)[number]["severity"];
    name: string;
    uploadId: string;
    match: ReturnType<typeof evaluateRule>[number];
  };
  const pending: Pending[] = [];
  const results: Prisma.InputJsonValue[] = [];
  const testedDomains = new Set<CaDomain>();
  let rulesEvaluated = 0;

  for (const rule of rules) {
    const parsed = CaRuleDefinitionSchema.safeParse(rule.definition);
    const upload = uploads.get(rule.domain);
    if (!parsed.success) {
      results.push({
        ruleId: rule.id,
        code: rule.code,
        skipped: "Invalid definition",
      });
      continue;
    }
    if (!upload) {
      results.push({
        ruleId: rule.id,
        code: rule.code,
        skipped: "No data uploaded",
      });
      continue;
    }

    const lookups: Record<string, Set<string>> = {};
    for (const name of referencedLookups(parsed.data)) {
      const [domain, field] = name.split(".") as [CaDomain, string];
      const source = uploads.get(domain);
      if (source) lookups[name] = buildLookup(await rowsFor(source.id), field);
    }

    const rows = await rowsFor(upload.id);
    const matches = evaluateRule(parsed.data, rows, {
      asOf: ymd(upload.asOfDate),
      lookups,
    });
    rulesEvaluated++;
    testedDomains.add(rule.domain);
    for (const match of matches) {
      pending.push({
        ruleId: rule.id,
        severity: rule.severity,
        name: rule.name,
        uploadId: upload.id,
        match,
      });
    }
    results.push({
      ruleId: rule.id,
      code: rule.code,
      uploadId: upload.id,
      rows: rows.length,
      matches: matches.length,
    });
  }

  let rowsIngested = 0;
  let rowsTested = 0;
  for (const [domain, upload] of uploads) {
    rowsIngested += upload.validRows;
    if (testedDomains.has(domain)) rowsTested += upload.validRows;
  }

  return withAuditedMutation(actor, "ca_rule.run_completed", async (tx) => {
    const branches = await tx.branch.findMany({
      where: { tenantId },
      select: { id: true, code: true, tenantId: true },
    });
    assertTenant(branches, tenantId);
    const branchIdByCode = new Map(
      branches.map((b) => [b.code.toUpperCase(), b.id]),
    );

    // Existing fingerprints per rule: these exceptions stay as they are.
    const existing = new Set<string>();
    const byRule = new Map<string, string[]>();
    for (const p of pending) {
      const list = byRule.get(p.ruleId) ?? [];
      list.push(p.match.fingerprint);
      byRule.set(p.ruleId, list);
    }
    for (const [ruleId, fingerprints] of byRule) {
      for (let i = 0; i < fingerprints.length; i += INSERT_CHUNK) {
        const found = await tx.dataException.findMany({
          where: {
            tenantId,
            ruleId,
            fingerprint: { in: fingerprints.slice(i, i + INSERT_CHUNK) },
          },
          select: { fingerprint: true, tenantId: true },
        });
        assertTenant(found, tenantId);
        for (const f of found) existing.add(`${ruleId}:${f.fingerprint}`);
      }
    }
    const fresh = pending.filter(
      (p) => !existing.has(`${p.ruleId}:${p.match.fingerprint}`),
    );

    const run = await tx.caRuleRun.create({
      data: {
        tenantId,
        trigger,
        startedById: actor.kind === "user" ? actor.userId : null,
        rulesEvaluated,
        rowsIngested,
        rowsTested,
        matches: pending.length,
        exceptionsCreated: fresh.length,
        results,
      },
      select: { id: true },
    });

    let created = 0;
    for (let i = 0; i < fresh.length; i += INSERT_CHUNK) {
      const result = await tx.dataException.createMany({
        data: fresh.slice(i, i + INSERT_CHUNK).map((p) => ({
          tenantId,
          ruleId: p.ruleId,
          runId: run.id,
          uploadId: p.uploadId,
          fingerprint: p.match.fingerprint,
          rowRef: p.match.rowRef.slice(0, 500),
          branchCode: p.match.branchCode,
          branchId: p.match.branchCode
            ? (branchIdByCode.get(p.match.branchCode.toUpperCase()) ?? null)
            : null,
          severity: p.severity,
          summary: `${p.name}: ${p.match.rowRef}`.slice(0, 500),
          detail: {
            ...p.match.detail,
            rowKeys: p.match.rowKeys,
          } as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
      });
      created += result.count;
    }

    const newHighOrCritical = fresh.filter(
      (p) => p.severity === "HIGH" || p.severity === "CRITICAL",
    ).length;

    if (newHighOrCritical > 0) {
      const recipients = await tx.user.findMany({
        where: {
          tenantId,
          status: "ACTIVE",
          roles: { hasSome: rolesWith("ca:manage") },
        },
        select: { id: true, tenantId: true },
      });
      assertTenant(
        recipients.map((r) => ({ tenantId: r.tenantId ?? "" })),
        tenantId,
      );
      await createInAppNotifications(
        tx,
        recipients.map((r) => ({
          tenantId,
          recipientId: r.id,
          type: "ca.exceptions_detected",
          title: `${newHighOrCritical} new high or critical data exception${newHighOrCritical === 1 ? "" : "s"}`,
          body:
            trigger === "SCHEDULED"
              ? "Found by the scheduled continuous-auditing run."
              : "Found by a continuous-auditing run.",
          href: "/continuous-auditing/exceptions?status=OPEN",
        })),
      );
    }

    return {
      runId: run.id,
      rulesEvaluated,
      matches: pending.length,
      exceptionsCreated: created,
      newHighOrCritical,
    };
  });
}
