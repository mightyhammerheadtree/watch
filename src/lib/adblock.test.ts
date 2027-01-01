import { describe, expect, it } from "vitest";
import { isAdHost, isAdUrl } from "./adblock";

describe("isAdUrl", () => {
  it("blocks the classic ad networks and their subdomains", () => {
    expect(isAdUrl("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js")).toBe(true);
    expect(isAdUrl("https://www.doubleclick.net/doubleclick/js/instream.js")).toBe(true);
    expect(isAdUrl("https://s.amazon-adsystem.com/iu3/anything")).toBe(true);
    expect(isAdUrl("https://tpc.googlesyndication.com/safeframe/1-0-40/html/container.html")).toBe(true);
  });

  it("blocks popup mills and native-ad networks", () => {
    expect(isAdUrl("https://xx.popcash.net/pop.js")).toBe(true);
    expect(isAdUrl("https://cdn.propellerads.com/push.js")).toBe(true);
    expect(isAdUrl("https://s.mgid.com/widget.js")).toBe(true);
  });

  it("blocks the popup-redirect networks seen on game portals", () => {
    // The reported case: a click on a game-site Roblox button opened
    // uk.fancapitalize.com in a new tab.
    expect(isAdUrl("https://uk.fancapitalize.com/")).toBe(true);
    expect(isAdUrl("https://www.fancapitalize.com/some/redirect")).toBe(true);
    expect(isAdUrl("https://go.onclkds.com/click")).toBe(true);
    expect(isAdUrl("https://s.galaksion.com/pop.js")).toBe(true);
    expect(isAdUrl("https://serve.themoneytizer.com/whatever")).toBe(true);
  });

  it("blocks ad-server first labels (ads.* / ad.*)", () => {
    expect(isAdUrl("https://ads.example.com/banner.js")).toBe(true);
    expect(isAdUrl("https://ad.network.example/script.js")).toBe(true);
  });

  it("blocks recognised fragments on unknown domains", () => {
    expect(isAdUrl("https://stats.taboola.example/widget")).toBe(true);
    expect(isAdUrl("https://anything.outbrainy.example/x")).toBe(true);
  });

  it("is case-insensitive and ignores ports and trailing dots", () => {
    expect(isAdUrl("https://ADS.DoubleClick.NET./x.js")).toBe(true);
    expect(isAdUrl("https://pagead2.googlesyndication.com:443/x.js")).toBe(true);
  });

  it("lets ordinary content through", () => {
    expect(isAdUrl("https://example.com/index.html")).toBe(false);
    expect(isAdUrl("https://cdn.jsdelivr.net/npm/lib@1/dist/lib.js")).toBe(false);
    expect(isAdUrl("https://images.mangadex.org/data/abc/page-0001.jpg")).toBe(false);
    expect(isAdUrl("https://api.mangadex.org/manga")).toBe(false);
    // Not substrings: real product domains that merely contain "ad".
    expect(isAdUrl("https://www.adobe.com/acrobat.js")).toBe(false);
    expect(isAdUrl("https://advent.example.com/page")).toBe(false);
    expect(isAdUrl("https://upload.wikimedia.org/img.png")).toBe(false);
  });

  it("passes unparseable input", () => {
    expect(isAdUrl("")).toBe(false);
    expect(isAdUrl("not a url")).toBe(false);
    expect(isAdHost("")).toBe(false);
  });
});
