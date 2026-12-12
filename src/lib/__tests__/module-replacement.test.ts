import { describe, expect, it } from "vitest";
import {
  checkModuleToggle,
  coreModulesToRestore,
  replacementsOf,
  type ReplaceableModule,
} from "../module-replacement";

const mod = (
  code: string,
  packCode: string | null,
  isActive: boolean,
  replaces: string[] = [],
  installed = true,
): ReplaceableModule => ({ code, packCode, isActive, replaces, installed });

describe("checkModuleToggle", () => {
  it("always allows switching a module on", () => {
    const cash = mod("CASH", "core", false);
    expect(checkModuleToggle(cash, true, [cash])).toEqual({ ok: true });
  });

  it("refuses to switch off a core module nothing replaces", () => {
    const cash = mod("CASH", "core", true);
    const verdict = checkModuleToggle(cash, false, [cash]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.error).toContain("none replaces CASH");
  });

  it("refuses while a replacement is off, naming it", () => {
    const deposits = mod("DEPOSITS", "core", true);
    const casa = mod("DEP-CASA", "ucb-deposits-kyc", true, ["DEPOSITS"]);
    const td = mod("DEP-TD", "ucb-deposits-kyc", false, ["DEPOSITS"]);
    expect(checkModuleToggle(deposits, false, [deposits, casa, td])).toEqual({
      ok: false,
      error: "Switch on DEP-TD first: it replaces DEPOSITS.",
    });
  });

  it("allows switching off a core module once every replacement is on", () => {
    const deposits = mod("DEPOSITS", "core", true);
    const casa = mod("DEP-CASA", "ucb-deposits-kyc", true, ["DEPOSITS"]);
    const td = mod("DEP-TD", "ucb-deposits-kyc", true, ["DEPOSITS"]);
    expect(checkModuleToggle(deposits, false, [deposits, casa, td])).toEqual({
      ok: true,
    });
  });

  it("refuses to switch off a replacement while the core module it replaces is off", () => {
    const cash = mod("CASH", "core", false);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, ["CASH"]);
    const verdict = checkModuleToggle(opsCash, false, [cash, opsCash]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok)
      expect(verdict.error).toMatch(/^Switch CASH back on first/);
  });

  it("allows switching off a replacement while the core module it replaces is on", () => {
    const cash = mod("CASH", "core", true);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, ["CASH"]);
    expect(checkModuleToggle(opsCash, false, [cash, opsCash])).toEqual({
      ok: true,
    });
  });

  it("ignores a replaces entry that names a non-core module or no installed module", () => {
    const bank = mod("CASH", null, false); // bank-authored, same code as a core area
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, [
      "CASH",
      "AREA_99",
    ]);
    expect(checkModuleToggle(opsCash, false, [bank, opsCash])).toEqual({
      ok: true,
    });
  });

  it("lets a bank-authored module be switched off freely", () => {
    const ops = mod("OPS", null, true);
    expect(checkModuleToggle(ops, false, [ops])).toEqual({ ok: true });
  });

  it("refuses to switch on a module whose pack is uninstalled", () => {
    const opsCash = mod(
      "OPS-CASH",
      "ucb-branch-operations",
      false,
      ["CASH"],
      false,
    );
    const verdict = checkModuleToggle(opsCash, true, [opsCash]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.error).toContain("uninstalled pack");
  });

  it("does not count a module of an uninstalled pack as a replacement", () => {
    const cash = mod("CASH", "core", true);
    // Switched on directly in the database; its pack is still uninstalled.
    const opsCash = mod(
      "OPS-CASH",
      "ucb-branch-operations",
      true,
      ["CASH"],
      false,
    );
    const verdict = checkModuleToggle(cash, false, [cash, opsCash]);
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.error).toContain("none replaces CASH");
  });
});

describe("replacementsOf", () => {
  it("lists installed modules that replace the code, and nothing else", () => {
    const cash = mod("CASH", "core", true);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, ["CASH"]);
    const gone = mod("OLD-CASH", "old-pack", false, ["CASH"], false);
    const other = mod("OPS-CLR", "ucb-branch-operations", true, ["CLEARING"]);
    expect(
      replacementsOf("CASH", [cash, opsCash, gone, other]).map((m) => m.code),
    ).toEqual(["OPS-CASH"]);
  });
});

describe("coreModulesToRestore", () => {
  it("keeps a core module off while every replacement is on", () => {
    const cash = mod("CASH", "core", false);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, ["CASH"]);
    expect(coreModulesToRestore([cash, opsCash])).toEqual([]);
  });

  it("restores a core module whose replacement no longer declares it", () => {
    // A pack upgrade dropped CASH from OPS-CASH's replaces.
    const cash = mod("CASH", "core", false);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, []);
    expect(coreModulesToRestore([cash, opsCash])).toEqual(["CASH"]);
  });

  it("restores a core module when a new replacement arrives switched off", () => {
    // A pack upgrade split the area: OPS-VAULT is new and installs off.
    const cash = mod("CASH", "core", false);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", true, ["CASH"]);
    const vault = mod("OPS-VAULT", "ucb-branch-operations", false, ["CASH"]);
    expect(coreModulesToRestore([cash, opsCash, vault])).toEqual(["CASH"]);
  });

  it("restores a core module whose only replacement's pack is uninstalled", () => {
    const cash = mod("CASH", "core", false);
    const opsCash = mod(
      "OPS-CASH",
      "ucb-branch-operations",
      false,
      ["CASH"],
      false,
    );
    expect(coreModulesToRestore([cash, opsCash])).toEqual(["CASH"]);
  });

  it("leaves core modules that are on, and non-core modules, alone", () => {
    const cash = mod("CASH", "core", true);
    const bank = mod("OPS", null, false);
    const opsCash = mod("OPS-CASH", "ucb-branch-operations", false, ["CASH"]);
    expect(coreModulesToRestore([cash, bank, opsCash])).toEqual([]);
  });
});
