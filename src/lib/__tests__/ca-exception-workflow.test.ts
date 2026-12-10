import { describe, it, expect } from "vitest";
import {
  allowedTransitions,
  appendNote,
  canEscalate,
  checkTransition,
  highestSeverity,
  noteRequired,
  planBulkTransition,
} from "@/lib/ca-exception-workflow";

describe("data exception workflow", () => {
  it("lets an open exception go under review without a note", () => {
    expect(checkTransition("OPEN", "UNDER_REVIEW", null)).toEqual({ ok: true });
  });

  it("requires a note to explain, close or reopen", () => {
    expect(noteRequired("EXPLAINED")).toBe(true);
    expect(checkTransition("UNDER_REVIEW", "EXPLAINED", "  ")).toMatchObject({
      ok: false,
    });
    expect(
      checkTransition(
        "UNDER_REVIEW",
        "EXPLAINED",
        "Customer produced the sanction letter",
      ),
    ).toEqual({ ok: true });
    expect(checkTransition("CLOSED", "OPEN", "")).toMatchObject({ ok: false });
    expect(
      checkTransition("CLOSED", "OPEN", "Recurred in December data"),
    ).toEqual({ ok: true });
  });

  it("never reaches ESCALATED by a plain status change", () => {
    expect(checkTransition("OPEN", "ESCALATED", "x")).toEqual({
      ok: false,
      error: "Use Escalate to observation.",
    });
  });

  it("only closes an escalated exception", () => {
    expect(allowedTransitions("ESCALATED")).toEqual(["CLOSED"]);
    expect(checkTransition("ESCALATED", "OPEN", "x")).toMatchObject({
      ok: false,
    });
  });

  it("escalates only what is still being triaged", () => {
    expect(canEscalate("OPEN")).toBe(true);
    expect(canEscalate("EXPLAINED")).toBe(true);
    expect(canEscalate("ESCALATED")).toBe(false);
    expect(canEscalate("CLOSED")).toBe(false);
  });

  it("splits a bulk change into applied and skipped rows with reasons", () => {
    const plan = planBulkTransition(
      [
        { id: "a", status: "OPEN" },
        { id: "b", status: "CLOSED" },
        { id: "c", status: "ESCALATED" },
        { id: "d", status: "UNDER_REVIEW" },
      ],
      "UNDER_REVIEW",
      null,
    );
    expect(plan.apply).toEqual(["a"]);
    expect(plan.skipped.map((s) => s.id)).toEqual(["b", "c", "d"]);
    expect(plan.skipped[2].reason).toBe("Already in that status.");
  });

  it("appends dated, attributed note lines", () => {
    const first = appendNote(null, {
      date: "09 Dec 2026",
      author: "Asha",
      text: " Checked voucher ",
    });
    expect(first).toBe("09 Dec 2026 · Asha: Checked voucher");
    expect(
      appendNote(first, {
        date: "10 Dec 2026",
        author: "Ravi",
        text: "Agreed",
      }),
    ).toBe("09 Dec 2026 · Asha: Checked voucher\n10 Dec 2026 · Ravi: Agreed");
  });

  it("picks the most severe level", () => {
    expect(highestSeverity(["MEDIUM", "CRITICAL", "HIGH"])).toBe("CRITICAL");
    expect(highestSeverity([])).toBe("LOW");
  });
});
