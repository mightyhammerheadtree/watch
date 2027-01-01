import { beforeEach, describe, expect, it } from "vitest";
import { handleStaticApi } from "./static-api";
import { updateSettings } from "../stores/settings";

beforeEach(() => {
  localStorage.clear();
});

async function jsonOf(response: Response | null): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!response) throw new Error("expected a response, got null");
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe("static route guards", () => {
  it("client-errors is accepted and dropped", async () => {
    const response = await handleStaticApi("/api/client-errors", { method: "POST", body: "{}" });
    expect(response?.status).toBe(204);
  });

  it("chat answers 410 (needs a hosted gateway)", async () => {
    const { status, body } = await jsonOf(await handleStaticApi("/api/chat/gateway"));
    expect(status).toBe(410);
    expect(body.error).toMatch(/hosted/);
  });

  it("unknown /api paths 404 as JSON", async () => {
    const { status } = await jsonOf(await handleStaticApi("/api/nope"));
    expect(status).toBe(404);
  });

  it("local game files explain the static build", async () => {
    const { status, body } = await jsonOf(await handleStaticApi("/games/2048/index.html"));
    expect(status).toBe(404);
    expect(body.error).toMatch(/not bundled/);
  });

  it("non-/api paths are not handled", async () => {
    expect(await handleStaticApi("/index.html")).toBeNull();
  });

  it("movies proxy refuses private and malformed urls without fetching", async () => {
    const blocked = await handleStaticApi("/api/movies/proxy?url=http://127.0.0.1/admin");
    expect(blocked?.status).toBe(403);
    const missing = await handleStaticApi("/api/movies/proxy");
    expect(missing?.status).toBe(400);
  });

  it("movies without a TMDB key explains itself (503)", async () => {
    updateSettings({ tmdbKey: "" });
    const { status, body } = await jsonOf(await handleStaticApi("/api/movies/trending/movie/week"));
    expect(status).toBe(503);
    expect(body.error).toMatch(/Settings > Proxy/);
  });
});

describe("device-local accounts", () => {
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    handleStaticApi(path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

  it("register, me, patch, saves round-trip", async () => {
    const registered = await jsonOf(
      await post("/api/account/register", { username: "Tester_1", password: "hunter22" }),
    );
    expect(registered.status).toBe(200);
    const token = String(registered.body.token);
    expect(token.length).toBeGreaterThan(10);
    const auth = { authorization: `Bearer ${token}` };

    const me = await jsonOf(await handleStaticApi("/api/account/me", { headers: auth }));
    expect(me.body.user).toMatchObject({ username: "tester_1", displayName: "tester_1" });

    const patched = await jsonOf(
      await handleStaticApi("/api/account/me", {
        method: "PATCH",
        headers: auth,
        body: JSON.stringify({ displayName: "Testy", bio: "hi" }),
      }),
    );
    expect(patched.body.user).toMatchObject({ displayName: "Testy", bio: "hi" });

    const saved = await jsonOf(
      await handleStaticApi("/api/account/saves/games_slot", {
        method: "PUT",
        headers: auth,
        body: new Blob(["save-bytes"], { type: "application/octet-stream" }),
      }),
    );
    expect(saved.body).toMatchObject({ key: "games_slot", size: 10 });

    const list = await jsonOf(await handleStaticApi("/api/account/saves", { headers: auth }));
    expect(list.body.saves).toEqual([expect.objectContaining({ key: "games_slot", size: 10 })]);

    const downloaded = await handleStaticApi("/api/account/saves/games_slot", { headers: auth });
    expect(await downloaded?.text()).toBe("save-bytes");
  });

  it("rejects duplicates, weak passwords and wrong logins", async () => {
    await post("/api/account/register", { username: "taken", password: "hunter22" });
    expect((await jsonOf(await post("/api/account/register", { username: "taken", password: "hunter22" }))).status).toBe(409);
    expect((await jsonOf(await post("/api/account/register", { username: "other", password: "short" }))).status).toBe(400);
    expect((await jsonOf(await post("/api/account/login", { username: "taken", password: "wrong-pass" }))).status).toBe(401);

    const login = await jsonOf(await post("/api/account/login", { username: "taken", password: "hunter22" }));
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ username: "taken" });
  });

  it("unauthenticated calls are 401", async () => {
    const { status } = await jsonOf(await handleStaticApi("/api/account/me"));
    expect(status).toBe(401);
  });

  it("avatar upload and serve round-trips", async () => {
    const registered = await jsonOf(await post("/api/account/register", { username: "pic", password: "hunter22" }));
    const auth = { authorization: `Bearer ${String(registered.body.token)}` };
    const put = await jsonOf(
      await handleStaticApi("/api/account/me/avatar", {
        method: "PUT",
        headers: auth,
        body: new Blob(["img"], { type: "image/webp" }),
      }),
    );
    expect(put.body.user).toMatchObject({ avatar: "/api/account/me/avatar" });

    const got = await handleStaticApi("/api/account/me/avatar", { headers: auth });
    expect(got?.headers.get("content-type")).toBe("image/webp");
    expect(await got?.text()).toBe("img");
  });
});
