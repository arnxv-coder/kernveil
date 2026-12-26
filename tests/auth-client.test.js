import { afterEach, describe, expect, it, vi } from "vitest";
import { authPost, fetchMe, fetchMeState, fetchQuotaStatus } from "../src/lib/authClient.js";

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("request de-duplication", () => {
  it("shares one in-flight GET between concurrent account reads", async () => {
    let resolveFetch;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = fetchMeState();
    const second = fetchMeState();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(response({ user: { email: "a@example.com", plan: { id: "free", name: "Free", deepPerWeek: 2 }, scans: [] } }));
    const [a, b] = await Promise.all([first, second]);
    expect(a.status).toBe("ok");
    expect(a.user.email).toBe("a@example.com");
    expect(b.user.email).toBe("a@example.com");
  });

  it("starts a fresh request after the previous one settles", async () => {
    const fetchMock = vi.fn(async () => response({ user: { email: "a@example.com" } }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchMeState();
    await fetchMeState();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("coalesces identical concurrent auth POSTs", async () => {
    let resolveFetch;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const body = { email: "a@example.com", password: "Password123" };
    const first = authPost("login", body);
    const second = authPost("login", body);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(response({ user: { email: "a@example.com" } }));
    const [a, b] = await Promise.all([first, second]);
    expect(a.user.email).toBe("a@example.com");
    expect(b.user.email).toBe("a@example.com");
  });

  it("keeps distinct auth payloads separate", async () => {
    const fetchMock = vi.fn(async () => response({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await Promise.all([
      authPost("logout", {}),
      authPost("register", { email: "b@example.com" }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("account states", () => {
  it("reports signed-out sessions as anonymous", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Sign in first." }, 401)));

    await expect(fetchMeState()).resolves.toEqual({ status: "anonymous", user: null, error: "" });
    await expect(fetchMe()).resolves.toBeNull();
  });

  it("separates server errors and network failures from signed-out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Server busy." }, 503)));
    await expect(fetchMeState()).resolves.toMatchObject({ status: "error", error: "Server busy." });

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    await expect(fetchMeState()).resolves.toMatchObject({ status: "error" });
    await expect(fetchMe()).resolves.toBeNull();
  });
});

describe("fetchQuotaStatus", () => {
  it("parses the weekly allowance and keeps the raw count", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response({ ok: true, plan: "premium", limit: 25, used: 4 }))
    );

    await expect(fetchQuotaStatus()).resolves.toEqual({
      ok: true,
      unauthenticated: false,
      error: "",
      plan: "premium",
      limit: 25,
      used: 4,
      rawUsed: 4,
    });
  });

  it("marks 401 as unauthenticated instead of an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ error: "Sign in first." }, 401)));
    await expect(fetchQuotaStatus()).resolves.toEqual({ ok: false, unauthenticated: true, error: "" });
  });

  it("rejects incomplete usage payloads", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ ok: true, limit: 0, used: 1 })));
    await expect(fetchQuotaStatus()).resolves.toMatchObject({ ok: false, unauthenticated: false });
  });

  it("surfaces network failure as unavailable usage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    await expect(fetchQuotaStatus()).resolves.toMatchObject({ ok: false, error: "Could not reach the server." });
  });
});
