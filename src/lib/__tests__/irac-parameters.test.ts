import { describe, it, expect } from "vitest";
import { DEFAULT_IRAC_PARAMETERS } from "../irac-engine";
import {
  iracParametersSchema,
  readIracParameterVersions,
  currentIracParameters,
  appendIracParameterVersion,
} from "../irac-parameters";

const meta = {
  publishedAt: "2026-12-09T10:00:00.000Z",
  publishedById: "u1",
  note: "Confirmed against the Master Circular",
};

describe("iracParametersSchema", () => {
  it("accepts the shipped defaults", () => {
    expect(
      iracParametersSchema.safeParse(DEFAULT_IRAC_PARAMETERS).success,
    ).toBe(true);
  });

  it("rejects a percentage above 100 and unknown keys", () => {
    const bad = structuredClone(DEFAULT_IRAC_PARAMETERS);
    bad.provisionPct.loss = 101;
    expect(iracParametersSchema.safeParse(bad).success).toBe(false);
    expect(
      iracParametersSchema.safeParse({ ...DEFAULT_IRAC_PARAMETERS, extra: 1 })
        .success,
    ).toBe(false);
  });

  it("requires the D2 limit to exceed the D1 limit", () => {
    const bad = { ...DEFAULT_IRAC_PARAMETERS, doubtfulD2MaxMonths: 12 };
    const r = iracParametersSchema.safeParse(bad);
    expect(r.success).toBe(false);
  });
});

describe("parameter versions in tenant settings", () => {
  it("no stored version → version 0, shipped defaults, flagged as default", () => {
    expect(currentIracParameters(null)).toEqual({
      version: 0,
      parameters: DEFAULT_IRAC_PARAMETERS,
      isDefault: true,
      publishedAt: null,
      note: null,
    });
    expect(currentIracParameters({ features: ["irac"] }).version).toBe(0);
  });

  it("appends versions without touching other settings or earlier versions", () => {
    const s0 = { features: ["irac"] };
    const first = appendIracParameterVersion(s0, {
      ...meta,
      parameters: DEFAULT_IRAC_PARAMETERS,
    });
    expect(first.version).toBe(1);
    const changed = structuredClone(DEFAULT_IRAC_PARAMETERS);
    changed.provisionPct.subStandard.unsecuredPct = 20;
    const second = appendIracParameterVersion(first.settings, {
      ...meta,
      note: "v2",
      parameters: changed,
    });
    expect(second.version).toBe(2);
    expect(second.settings.features).toEqual(["irac"]);

    const versions = readIracParameterVersions(second.settings);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[0].parameters.provisionPct.subStandard.unsecuredPct).toBe(
      10,
    );

    const current = currentIracParameters(second.settings);
    expect(current.version).toBe(2);
    expect(current.isDefault).toBe(false);
    expect(current.parameters.provisionPct.subStandard.unsecuredPct).toBe(20);
    expect(current.note).toBe("v2");
    // input not mutated
    expect(s0).toEqual({ features: ["irac"] });
  });

  it("drops malformed stored entries instead of throwing", () => {
    const settings = {
      irac: {
        parameterVersions: [
          { version: 1, junk: true },
          { version: 2, ...meta, parameters: DEFAULT_IRAC_PARAMETERS },
        ],
      },
    };
    expect(readIracParameterVersions(settings).map((v) => v.version)).toEqual([
      2,
    ]);
    expect(
      appendIracParameterVersion(settings, {
        ...meta,
        parameters: DEFAULT_IRAC_PARAMETERS,
      }).version,
    ).toBe(3);
  });
});
