import { asset } from "./asset";

describe("asset", () => {
  it("resolves relative paths against the document base", () => {
    expect(asset("assets/icons/discord/sprite.svg")).toBe(new URL("assets/icons/discord/sprite.svg", document.baseURI).href);
  });
  it("rejects root-absolute paths, which break the CDN build", () => {
    expect(() => asset("/assets/x.png")).toThrow(/relative/);
  });
  it("uses the mirror the S3 loader picked, and the document when it has none", () => {
    const previous = window.breezeConfig;
    window.breezeConfig = {
      api: "",
      wisp: "",
      ready: Promise.resolve(),
      cdn: (path) => (path.startsWith("assets/img/") ? `https://cdn.jsdelivr.net/gh/o/r@v/${path}` : null),
    };
    try {
      expect(asset("assets/img/games/x.png")).toBe("https://cdn.jsdelivr.net/gh/o/r@v/assets/img/games/x.png");
      expect(asset("assets/vendor/sapphire.mjs")).toBe(new URL("assets/vendor/sapphire.mjs", document.baseURI).href);
    } finally {
      window.breezeConfig = previous;
    }
  });
});
