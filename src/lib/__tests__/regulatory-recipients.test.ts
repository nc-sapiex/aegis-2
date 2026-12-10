import { describe, it, expect } from "vitest";
import { rolesWithPermissionPure } from "../regulatory-recipients";

describe("rolesWithPermissionPure", () => {
  it("CAE alone approves ATRs", () => {
    expect(rolesWithPermissionPure("regulatory:atr_approve")).toEqual(["CAE"]);
  });

  it("CAE and CCO record submission", () => {
    expect(rolesWithPermissionPure("regulatory:atr_submit").sort()).toEqual([
      "CAE",
      "CCO",
    ]);
  });
});
