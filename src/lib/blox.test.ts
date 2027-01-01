import { bloxUrl } from "./blox";

const cdn = { protocol: "https:", hostname: "cdn.jsdelivr.net", host: "cdn.jsdelivr.net", href: "https://cdn.jsdelivr.net/gh/a/svg@main/index.svg" };
const launch = { placeId: "77", serverId: "abc-123" };

it("opens the API server's /blox/ when the build ships no copy of its own", () => {
  const url = new URL(bloxUrl(cdn, "https://api.test", undefined, "wss://api.test/wind/", launch));
  expect(url.origin + url.pathname).toBe("https://api.test/blox/");
  expect(url.searchParams.get("placeId")).toBe("77");
  expect(url.searchParams.get("gameInstanceId")).toBe("abc-123");
  expect(url.searchParams.get("wisp")).toBe("wss://api.test/wind/");
  expect(url.searchParams.has("api")).toBe(false);
});

it("opens the CDN build's own copy, naming the API server it loads the engine from", () => {
  const local = "https://cdn.jsdelivr.net/gh/a/svg@main/blox/index.svg";
  const url = new URL(bloxUrl(cdn, "https://api.test/", undefined, "wss://api.test/wind/", launch, local));
  expect(url.origin + url.pathname).toBe(local);
  expect(url.searchParams.get("placeId")).toBe("77");
  expect(url.searchParams.get("gameInstanceId")).toBe("abc-123");
  expect(url.searchParams.get("wisp")).toBe("wss://api.test/wind/");
  expect(url.searchParams.get("api")).toBe("https://api.test");
});
