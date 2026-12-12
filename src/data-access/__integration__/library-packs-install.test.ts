import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installPack, uninstallPack } from "@/data-access/pack-install";
import { readPackArchive } from "@/lib/pack/inspect";
import type { Actor } from "@/lib/session-context";
import { setSessionContext } from "@/lib/session-context";
import {
  integrationOwner,
  createTenant,
  createUser,
  resetDatabase,
  withFixtures,
} from "../../../tests/integration/harness";

/**
 * Installs core and then every library pack (docs/superpowers/specs/
 * 2026-12-09-content-pack-library-design.md) into one tenant, built and
 * signed by the real CLI. Proves the design's two install-time assumptions:
 * no pack's codes land on another pack's rows, and the installer rebuilds
 * the root → section → statement tree from paths.
 */

const LIBRARY_PREFIX = "ucb-";

let tenantId: string;
let userId: string;
let workDir: string;
let publicKeyPem: string;
const archives = new Map<string, string>();
let libraryPackIds: string[] = [];

beforeAll(async () => {
  await resetDatabase();
  await withFixtures(async () => {
    tenantId = (await createTenant("Library Pack Bank")).id;
    userId = (await createUser(tenantId, ["SYSTEM_ADMIN"])).id;
  });

  workDir = await mkdtemp(join(tmpdir(), "library-packs-"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privateKeyPath = join(workDir, "private.pem");
  await writeFile(
    privateKeyPath,
    privateKey.export({ type: "pkcs8", format: "pem" }),
  );
  publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();

  libraryPackIds = (await readdir("packs", { withFileTypes: true }))
    .filter((d) => d.isDirectory() && d.name.startsWith(LIBRARY_PREFIX))
    .map((d) => d.name)
    .sort();

  for (const id of ["core", ...libraryPackIds]) {
    const file = join(workDir, `${id}.aegispack`);
    execFileSync("npx", [
      "tsx",
      "scripts/aegis-pack/cli.ts",
      "build",
      `packs/${id}`,
      "--out",
      file,
    ]);
    execFileSync("npx", [
      "tsx",
      "scripts/aegis-pack/cli.ts",
      "sign",
      file,
      "--key",
      privateKeyPath,
    ]);
    archives.set(id, file);
  }
}, 180_000);

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
  await integrationOwner.$disconnect();
});

describe("content pack library, installed over core", () => {
  it("installs core and every library pack", async () => {
    expect(libraryPackIds.length).toBeGreaterThan(0);
    const actor: Actor = { kind: "user", userId, tenantId };
    const features = libraryPackIds.map((id) => `pack:${id}@^1.0.0`);
    for (const id of ["core", ...libraryPackIds]) {
      const result = await installPack(
        tenantId,
        actor,
        archives.get(id)!,
        publicKeyPem,
        features,
      );
      expect(result, id).toEqual({
        success: true,
        data: { packCode: id, version: "1.0.0" },
      });
    }
  }, 120_000);

  it("every pack's modules, nodes and questions land under that pack and nowhere else", async () => {
    for (const id of ["core", ...libraryPackIds]) {
      const files = await readPackArchive(archives.get(id)!);
      const install = await integrationOwner.contentPackInstall.findFirst({
        where: { tenantId, packCode: id },
      });
      expect(install, id).not.toBeNull();

      const modules = await integrationOwner.auditModule.findMany({
        where: { tenantId, code: { in: files.modules.map((m) => m.code) } },
      });
      expect(modules, id).toHaveLength(files.modules.length);
      expect(
        modules.every((m) => m.packId === install!.id),
        id,
      ).toBe(true);
      const moduleIds = new Set(modules.map((m) => m.id));

      const nodes = await integrationOwner.examinationNode.findMany({
        where: { tenantId, code: { in: files.nodes.map((n) => n.code) } },
      });
      expect(nodes, id).toHaveLength(files.nodes.length);
      expect(
        nodes.every((n) => moduleIds.has(n.moduleId!)),
        id,
      ).toBe(true);

      const questionCount = await integrationOwner.examinationQuestion.count({
        where: { tenantId, moduleId: { in: [...moduleIds] } },
      });
      expect(questionCount, id).toBe(files.questions.length);
    }
  });

  it("every library section and statement has its parent linked", async () => {
    const libraryInstalls = await integrationOwner.contentPackInstall.findMany({
      where: { tenantId, packCode: { in: libraryPackIds } },
      select: { id: true },
    });
    const orphans = await integrationOwner.examinationNode.findMany({
      where: {
        tenantId,
        depth: { gte: 2 },
        parentId: null,
        module: { packId: { in: libraryInstalls.map((i) => i.id) } },
      },
      select: { code: true },
    });
    expect(orphans.map((n) => n.code)).toEqual([]);
  });

  it("add-on modules carry their branch-profile applicability", async () => {
    const forex = await integrationOwner.auditModule.findFirst({
      where: { tenantId, code: "FX-ADB" },
    });
    expect(forex?.applicability).toEqual({ hasForex: true });
  });

  // Spec 2026-09-12 §7.6 and library design §3: core's modules install on,
  // every other pack's modules install off, so adding a library pack changes
  // nothing new engagements auto-select until an admin switches a module on.
  it("installs core modules on and every library module off", async () => {
    const modules = await integrationOwner.auditModule.findMany({
      where: { tenantId, packId: { not: null } },
      select: {
        code: true,
        isActive: true,
        packInstall: { select: { packCode: true } },
      },
    });
    const core = modules.filter((m) => m.packInstall?.packCode === "core");
    const library = modules.filter((m) =>
      libraryPackIds.includes(m.packInstall?.packCode ?? ""),
    );
    expect(core.length).toBeGreaterThan(0);
    expect(library.length).toBeGreaterThan(0);
    expect(core.filter((m) => !m.isActive).map((m) => m.code)).toEqual([]);
    expect(library.filter((m) => m.isActive).map((m) => m.code)).toEqual([]);
  });

  it("records each library module's core replacements", async () => {
    const opsCash = await integrationOwner.auditModule.findFirst({
      where: { tenantId, code: "OPS-CASH" },
    });
    expect(opsCash?.replaces).toEqual(["CASH"]);
  });

  it("an install switches back on a core module whose replacement is off", async () => {
    // CASH is off behind OPS-CASH. Then a module replacing CASH appears
    // switched off, as when a pack upgrade splits OPS-CASH in two.
    await integrationOwner.$transaction(async (tx) => {
      await setSessionContext(tx, {
        actor: { kind: "user", userId, tenantId },
        actionType: "module.toggled",
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "OPS-CASH" } },
        data: { isActive: true },
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "CASH" } },
        data: { isActive: false },
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "OPS-CLR" } },
        data: { replaces: ["CLEARING", "CASH"], isActive: false },
      });
    });

    // Reinstalling another pack runs the installer's restore step.
    const result = await installPack(
      tenantId,
      { kind: "user", userId, tenantId },
      archives.get("ucb-deposits-kyc")!,
      publicKeyPem,
      libraryPackIds.map((id) => `pack:${id}@^1.0.0`),
    );
    expect(result.success).toBe(true);

    const cash = await integrationOwner.auditModule.findFirst({
      where: { tenantId, code: "CASH" },
    });
    expect(cash?.isActive).toBe(true);

    // restore OPS-CLR's pack-declared replaces for the tests below
    await integrationOwner.$transaction(async (tx) => {
      await setSessionContext(tx, {
        actor: { kind: "user", userId, tenantId },
        actionType: "module.toggled",
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "OPS-CLR" } },
        data: { replaces: ["CLEARING"] },
      });
    });
  }, 60_000);

  // Runs last: it uninstalls ucb-branch-operations.
  it("uninstalling a library pack switches back on the core modules it replaced", async () => {
    await integrationOwner.$transaction(async (tx) => {
      await setSessionContext(tx, {
        actor: { kind: "user", userId, tenantId },
        actionType: "module.toggled",
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "OPS-CASH" } },
        data: { isActive: true },
      });
      await tx.auditModule.update({
        where: { tenantId_code: { tenantId, code: "CASH" } },
        data: { isActive: false },
      });
    });

    await integrationOwner.$transaction(async (tx) => {
      await setSessionContext(tx, {
        actor: { kind: "user", userId, tenantId },
        actionType: "pack.uninstalled",
      });
      await uninstallPack(tx, tenantId, "ucb-branch-operations");
    });

    const cash = await integrationOwner.auditModule.findFirst({
      where: { tenantId, code: "CASH" },
    });
    const opsCash = await integrationOwner.auditModule.findFirst({
      where: { tenantId, code: "OPS-CASH" },
    });
    expect(opsCash?.isActive).toBe(false);
    expect(cash?.isActive).toBe(true);
  });
});
