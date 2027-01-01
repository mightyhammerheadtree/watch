import { createBloxLaunchPlugin } from "./blox";

type Handler = (...args: unknown[]) => void;

const PROTOCOL = `roblox-player:1+launchmode:play+gameinfo:abc+placelauncherurl:${encodeURIComponent(
  "https://assetgame.roblox.com/game/placelauncher.ashx?request=RequestGame&placeId=77",
)}`;

let taps: Map<unknown, Handler>;
let opened: string[];
let jar: string;

class FakeBase {
  constructor(readonly name: string, readonly dependencies: string[]) {}
  install(): void {}
  tap(hook: unknown, handler: Handler): void {
    taps.set(hook, handler);
  }
}

// The parts of a Scramjet frame client and proxied window the plugin uses.
function hookedPage() {
  const proxies: Record<string, { apply(context: unknown): void }> = {};
  const traps: { set(context: unknown, value: unknown): void }[] = [];
  const client = {
    meta: { base: new URL("https://www.roblox.com/games/77") },
    unrewriteUrl: (url: string) => url,
    Proxy: (path: string, handlers: { apply(context: unknown): void }) => void (proxies[path] = handlers),
    RawTrap: (_target: unknown, _property: string, handlers: { set(context: unknown, value: unknown): void }) => void traps.push(handlers),
  };
  taps.get("init.post")!({ client, window });
  return { proxies, iframeSrc: traps[0]! };
}

function applyContext(...args: unknown[]) {
  const state = { returned: false, value: undefined as unknown };
  return { args, this: undefined, return: (value: unknown) => Object.assign(state, { returned: true, value }), state };
}

beforeEach(() => {
  taps = new Map();
  opened = [];
  vi.spyOn(window, "open").mockImplementation((url) => {
    opened.push(String(url));
    return window;
  });
  jar = "{}";
  localStorage.clear();
  const plugin = createBloxLaunchPlugin(FakeBase as never, () => jar);
  plugin.install({ hooks: { init: { post: "init.post" }, fetch: { intercept: "fetch.intercept", response: "fetch.response" } } });
});

afterEach(() => vi.restoreAllMocks());

it("opens /blox/ on the place instead of loading a roblox-player iframe", () => {
  const { iframeSrc } = hookedPage();
  const set = vi.fn();
  iframeSrc.set({ set }, PROTOCOL);
  expect(set).not.toHaveBeenCalled();
  expect(opened).toHaveLength(1);
  const url = new URL(opened[0]!);
  expect(url.pathname).toBe("/blox/");
  expect(url.searchParams.get("placeId")).toBe("77");
  expect(url.searchParams.get("wisp")).toMatch(/^wss?:\/\//);
});

it("hands the live roblox.com session to /blox/ before opening it", () => {
  jar = JSON.stringify({
    a: { name: ".ROBLOSECURITY", value: "_|WARNING:-DO-NOT-SHARE-THIS.abc", domain: ".roblox.com" },
    b: { name: ".ROBLOSECURITY", value: "other", domain: ".example.com" },
  });
  hookedPage().iframeSrc.set({ set: vi.fn() }, PROTOCOL);
  expect(opened).toHaveLength(1);
  expect(localStorage.getItem("blox.handoff")).toBe("_|WARNING:-DO-NOT-SHARE-THIS.abc");
});

it("leaves every other iframe alone", () => {
  const { iframeSrc } = hookedPage();
  const set = vi.fn();
  iframeSrc.set({ set }, "https://www.roblox.com/embed");
  expect(set).toHaveBeenCalledWith("https://www.roblox.com/embed");
  expect(opened).toEqual([]);
});

it("turns window.open of /games/start into /blox/ with the server", () => {
  const { proxies } = hookedPage();
  const context = applyContext("https://www.roblox.com/games/start?placeId=5&gameInstanceId=aa-bb", "_blank");
  proxies["window.open"]!.apply(context);
  expect(context.state).toEqual({ returned: true, value: null });
  const url = new URL(opened[0]!);
  expect(url.searchParams.get("placeId")).toBe("5");
  expect(url.searchParams.get("gameInstanceId")).toBe("aa-bb");
});

it("answers a navigation to /games/start in the tab with a launching page", () => {
  const result: { response?: { body: string; status: number } } = {};
  const Headers = { fromRawHeaders: (raw: [string, string][]) => raw };
  taps.get("fetch.intercept")!(
    {
      parsed: { isIframe: false, destination: "document", url: new URL("https://www.roblox.com/games/start?placeId=9") },
      request: { initialHeaders: { constructor: Headers } },
    },
    result,
  );
  expect(result.response?.status).toBe(200);
  expect(result.response?.body).toContain("new window");
  expect(new URL(opened[0]!).searchParams.get("placeId")).toBe("9");
});

it("tells roblox.com pages a Chromebook is not ChromeOS, so Play takes the desktop path", () => {
  const page = (host: string) => {
    const result = { response: { body: '<meta name="device-meta" data-is-chrome-os="true" data-is-desktop="true">', status: 200 } };
    taps.get("fetch.response")!({ parsed: { destination: "document", url: new URL(`https://${host}/games/9`) } }, result);
    return result.response.body;
  };
  expect(page("www.roblox.com")).toContain('data-is-chrome-os="false"');
  expect(page("example.com")).toContain('data-is-chrome-os="true"');
});
