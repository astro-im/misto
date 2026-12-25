import { describe, expect, it, vi } from "vitest";
import { ensureSmartLoginPromotesConnection, filterNavUrlsForProtocol } from "./imClient";

describe("filterNavUrlsForProtocol", () => {
  it("strips non-loopback http:// and ws:// endpoints when loaded over https:", () => {
    expect(
      filterNavUrlsForProtocol(
        [
          "https://misto.codepixel.top",
          "http://60.204.186.3:18080",
          "wss://misto.codepixel.top/nav-ws/",
          "ws://60.204.186.3:18889/",
          "http://127.0.0.1:18080",
          "ws://localhost:18889/",
        ],
        "https:",
      ),
    ).toEqual([
      "https://misto.codepixel.top",
      "wss://misto.codepixel.top/nav-ws/",
      "http://127.0.0.1:18080",
      "ws://localhost:18889/",
    ]);
  });

  it("keeps all configured endpoints when running over http: in local dev", () => {
    const raw = ["http://60.204.186.3:18080", "ws://60.204.186.3:18889/"];
    expect(filterNavUrlsForProtocol(raw, "http:")).toEqual(raw);
  });
});

describe("ensureSmartLoginPromotesConnection", () => {
  it("calls authWithToken when smartLogin only executed refreshToken (expired access token)", async () => {
    const authCalls: string[] = [];
    const userSvc = {
      currentRefreshToken: "rt_keep" as string | null,
      async authWithToken(token: string) {
        authCalls.push(token);
        this.currentRefreshToken = null;
        return { token, refreshToken: "", userId: "u_1" };
      },
      async smartLogin() {
        return {
          token: "fresh_access_jwt",
          refreshToken: "rt_keep",
          refreshExpiresIn: 86400,
          userId: "u_1",
        };
      },
    };

    const client = ensureSmartLoginPromotesConnection({ user: userSvc });
    const res = await client.user.smartLogin();

    expect(authCalls).toEqual(["fresh_access_jwt"]);
    expect(res.token).toBe("fresh_access_jwt");
    expect(res.refreshToken).toBe("rt_keep");
    expect(res.refreshExpiresIn).toBe(86400);
    expect(userSvc.currentRefreshToken).toBe("rt_keep");
  });

  it("does not double-call authWithToken when smartLogin already authenticated via valid stored token", async () => {
    const authSpy = vi.fn(async (token: string) => ({
      token,
      refreshToken: "rt_1",
      userId: "u_1",
    }));
    const userSvc = {
      authWithToken: authSpy,
      async smartLogin() {
        return this.authWithToken("valid_stored_jwt");
      },
    };

    const client = ensureSmartLoginPromotesConnection({ user: userSvc });
    const res = await client.user.smartLogin();

    expect(authSpy).toHaveBeenCalledTimes(1);
    expect(res.token).toBe("valid_stored_jwt");
  });

  it("promotes connection when initial authWithToken throws TokenExpired and falls back to refreshToken", async () => {
    const authCalls: string[] = [];
    const userSvc = {
      currentRefreshToken: "rt_fallback" as string | null,
      async authWithToken(token: string) {
        authCalls.push(token);
        if (token === "stale_jwt") {
          throw Object.assign(new Error("token expired"), { code: 5011040 });
        }
        return { token, refreshToken: "", userId: "u_2" };
      },
      async smartLogin() {
        try {
          return await this.authWithToken("stale_jwt");
        } catch {
          return {
            token: "renewed_jwt",
            refreshToken: "rt_fallback",
            userId: "u_2",
          };
        }
      },
    };

    const client = ensureSmartLoginPromotesConnection({ user: userSvc });
    const res = await client.user.smartLogin();

    expect(authCalls).toEqual(["stale_jwt", "renewed_jwt"]);
    expect(res.token).toBe("renewed_jwt");
    expect(res.refreshToken).toBe("rt_fallback");
  });
});
