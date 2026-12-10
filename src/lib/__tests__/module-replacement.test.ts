import { describe, expect, it } from "vitest";
import {
  checkModuleToggle,
  type ReplaceableModule,
} from "../module-replacement";

const mod = (
  code: string,
  packCode: string | null,
  isActive: boolean,
  replaces: string[] = [],
): ReplaceableModule => ({ code, packCode, isActive, replaces });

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
});
