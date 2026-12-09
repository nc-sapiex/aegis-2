/**
 * GET /api/notifications: recipient and tenant come from the session only,
 * and a malformed cursor never reaches the DAL.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/data-access/session", () => ({ getRequiredSession: vi.fn() }));
vi.mock("@/data-access/in-app-notifications", () => ({
  listInAppNotifications: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { GET } from "../route";
import { getRequiredSession } from "@/data-access/session";
import { listInAppNotifications } from "@/data-access/in-app-notifications";
import { fakeSession, OBSERVATION_A, USER_B } from "@/test/factories";

function request(query = "") {
  return new NextRequest(`http://localhost:3000/api/notifications${query}`);
}

describe("GET /api/notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listInAppNotifications).mockResolvedValue({
      unreadCount: 1,
      items: [],
      nextCursor: null,
    });
  });

  it("returns the session user's page", async () => {
    const session = fakeSession({ roles: ["AUDITEE"] });
    vi.mocked(getRequiredSession).mockResolvedValue(session as never);

    const res = await GET(request(`?recipientId=${USER_B}&tenantId=x`));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      unreadCount: 1,
      items: [],
      nextCursor: null,
    });
    // Query parameters other than cursor are ignored; identity is the session.
    expect(listInAppNotifications).toHaveBeenCalledWith(session, {
      cursor: null,
    });
  });

  it("passes a valid cursor through", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(fakeSession() as never);

    await GET(request(`?cursor=${OBSERVATION_A}`));

    expect(vi.mocked(listInAppNotifications).mock.calls[0][1]).toEqual({
      cursor: OBSERVATION_A,
    });
  });

  it("rejects a malformed cursor before the DAL", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(fakeSession() as never);

    const res = await GET(request("?cursor=1%27%20OR%201%3D1"));

    expect(res.status).toBe(400);
    expect(listInAppNotifications).not.toHaveBeenCalled();
  });

  it("answers 401 when there is no session", async () => {
    vi.mocked(getRequiredSession).mockRejectedValue(
      Object.assign(new Error("NEXT_REDIRECT"), {
        digest: "NEXT_REDIRECT;replace;/login;307;",
      }),
    );

    const res = await GET(request());

    expect(res.status).toBe(401);
  });

  it("answers 500 without detail when the DAL fails", async () => {
    vi.mocked(getRequiredSession).mockResolvedValue(fakeSession() as never);
    vi.mocked(listInAppNotifications).mockRejectedValue(new Error("db down"));

    const res = await GET(request());

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to load notifications" });
  });
});
