import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/in-app-notifications", () => ({
  markInAppNotificationRead: vi.fn(),
  markAllInAppNotificationsRead: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { markAllNotificationsRead, markNotificationRead } from "../mark-read";
import { getRequiredSession } from "@/data-access/session";
import {
  markAllInAppNotificationsRead,
  markInAppNotificationRead,
} from "@/data-access/in-app-notifications";
import { fakeSession, OBSERVATION_A } from "@/test/factories";

describe("notification mark-read actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequiredSession).mockResolvedValue(
      fakeSession({ roles: ["AUDITEE"] }) as never,
    );
  });

  it("marks one notification read for the session user", async () => {
    vi.mocked(markInAppNotificationRead).mockResolvedValue(1);

    const result = await markNotificationRead(OBSERVATION_A);

    expect(result).toEqual({ success: true, data: { updated: 1 } });
    const [session, id] = vi.mocked(markInAppNotificationRead).mock.calls[0];
    expect(session.user.id).toBe(fakeSession().user.id);
    expect(id).toBe(OBSERVATION_A);
  });

  it("is not an error when nothing matched (already read, or not yours)", async () => {
    vi.mocked(markInAppNotificationRead).mockResolvedValue(0);

    expect(await markNotificationRead(OBSERVATION_A)).toEqual({
      success: true,
      data: { updated: 0 },
    });
  });

  it("rejects a malformed id without touching the DAL", async () => {
    const result = await markNotificationRead("not-a-uuid");

    expect(result).toEqual({
      success: false,
      error: "Invalid notification id.",
    });
    expect(markInAppNotificationRead).not.toHaveBeenCalled();
  });

  it("returns an error result instead of throwing", async () => {
    vi.mocked(markInAppNotificationRead).mockRejectedValue(new Error("boom"));

    const result = await markNotificationRead(OBSERVATION_A);

    expect(result.success).toBe(false);
  });

  it("marks all read for the session user", async () => {
    vi.mocked(markAllInAppNotificationsRead).mockResolvedValue(3);

    expect(await markAllNotificationsRead()).toEqual({
      success: true,
      data: { updated: 3 },
    });
  });
});
