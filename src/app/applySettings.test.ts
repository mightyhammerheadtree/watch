import { applySettings } from "./applySettings";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../lib/settings";

const make = (patch: Partial<Settings> = {}): Settings => sanitizeSettings({ ...DEFAULT_SETTINGS, ...patch });
const root = document.documentElement;

function reset() {
  document.head.innerHTML = '<link rel="icon" type="image/webp" href="./assets/img/fav.webp">';
  document.title = "breeze";
  root.className = "";
  root.removeAttribute("style");
  delete window.breezeAppearance;
  delete window.breezeGlyphs;
}
beforeEach(reset);

describe("applySettings cloak", () => {
  it("sets the cloak title and icon", () => {
    applySettings(make({ cloakTitle: "Classes", cloakIcon: "https://icons.example/c.ico" }));
    expect(document.title).toBe("Classes");
    const icon = document.querySelector('link[rel="icon"]')!;
    expect(icon.getAttribute("href")).toBe("https://icons.example/c.ico");
    expect(icon.hasAttribute("type")).toBe(false);
  });

  it("falls back to breeze and the default icon when blank", () => {
    applySettings(make({ cloakTitle: "Classes", cloakIcon: "https://icons.example/c.ico" }));
    applySettings(make());
    expect(document.title).toBe("breeze");
    const icon = document.querySelector('link[rel="icon"]')!;
    expect(icon.getAttribute("href")).toMatch(/assets\/img\/fav\.webp$/);
    expect(icon.getAttribute("type")).toBe("image/webp");
  });

  it("only cloaks while the tab is hidden with disguise-when-away", () => {
    const hidden = vi.spyOn(document, "hidden", "get");
    hidden.mockReturnValue(false);
    applySettings(make({ cloakTitle: "Classes", cloakOnBlur: true }));
    expect(document.title).toBe("breeze");
    hidden.mockReturnValue(true);
    applySettings(make({ cloakTitle: "Classes", cloakOnBlur: true }));
    expect(document.title).toBe("Classes");
    hidden.mockRestore();
  });

  it("copes with a page that has no icon link", () => {
    document.head.innerHTML = "";
    expect(() => applySettings(make({ cloakIcon: "https://icons.example/c.ico" }))).not.toThrow();
  });
});

describe("applySettings classes and layout", () => {
  it("toggles no-motion, glass and has-grid", () => {
    applySettings(make({ animations: false, glass: true, showGrid: true }));
    expect(root.classList.contains("no-motion")).toBe(true);
    expect(root.classList.contains("glass")).toBe(true);
    expect(root.classList.contains("has-grid")).toBe(true);
    applySettings(make({ animations: true, glass: false, showGrid: false }));
    expect(root.classList.contains("no-motion")).toBe(false);
    expect(root.classList.contains("glass")).toBe(false);
    expect(root.classList.contains("has-grid")).toBe(false);
  });

  it("sets the UI scale as a root font size and clears it at 100%", () => {
    applySettings(make({ uiScale: "large" }));
    expect(root.style.fontSize).toBe("112.5%");
    applySettings(make({ uiScale: "compact" }));
    expect(root.style.fontSize).toBe("90%");
    applySettings(make({ uiScale: "default" }));
    expect(root.style.fontSize).toBe("");
  });
});

describe("applySettings font", () => {
  it("injects one font link and sets --font", () => {
    applySettings(make({ font: "inter" }));
    const link = document.querySelector<HTMLLinkElement>("link#font-link")!;
    expect(link.href).toContain("fonts.googleapis.com/css2?family=Inter");
    expect(root.style.getPropertyValue("--font")).toContain('"Inter"');
    applySettings(make({ font: "inter" }));
    expect(document.querySelectorAll("link#font-link")).toHaveLength(1);
  });

  it("replaces the link when the font changes and removes it for system fonts", () => {
    applySettings(make({ font: "inter" }));
    applySettings(make({ font: "poppins" }));
    expect(document.querySelector<HTMLLinkElement>("link#font-link")!.href).toContain("Poppins");
    applySettings(make({ font: "arial" }));
    expect(document.querySelector("link#font-link")).toBeNull();
    expect(root.style.getPropertyValue("--font")).toMatch(/^Arial, /);
  });

  it("sets the body weight the font asks for, 400 otherwise", () => {
    applySettings(make({ font: "lexend" }));
    expect(root.style.getPropertyValue("--font-weight")).toBe("350");
    applySettings(make({ font: "inter" }));
    expect(root.style.getPropertyValue("--font-weight")).toBe("400");
  });

  it("loads a custom Google font and falls back to the default when it has no name", () => {
    applySettings(make({ font: "custom", customFont: "Space Grotesk" }));
    expect(document.querySelector<HTMLLinkElement>("link#font-link")!.href).toBe(
      "https://fonts.googleapis.com/css2?family=Space+Grotesk&display=swap",
    );
    expect(root.style.getPropertyValue("--font")).toMatch(/^"Space Grotesk", "Lexend", /);
    applySettings(make({ font: "custom", customFont: "" }));
    expect(document.querySelector<HTMLLinkElement>("link#font-link")!.href).toContain("family=Lexend");
    expect(root.style.getPropertyValue("--font")).toMatch(/^"Lexend", /);
  });

  it("resolves bundled font stylesheets against the document", () => {
    applySettings(make({ font: "conduit-itc" }));
    const link = document.querySelector<HTMLLinkElement>("link#font-link")!;
    expect(link.href).toBe(new URL("assets/fonts/conduit-itc/conduit-itc.css", document.baseURI).href);
  });
});

describe("applySettings head scripts", () => {
  it("delegates appearance and accent to breezeAppearance.sync and never writes #colorlink", () => {
    document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="./assets/css/colors/default.css" id="colorlink">');
    const sync = vi.fn();
    window.breezeAppearance = { sync };
    applySettings(make({ theme: "rose" }));
    expect(sync).toHaveBeenCalledTimes(1);
    expect(document.getElementById("colorlink")!.getAttribute("href")).toBe("./assets/css/colors/default.css");
  });

  it("passes disguiseText to breezeGlyphs.set", () => {
    const set = vi.fn();
    window.breezeGlyphs = { set, enable() {}, disable() {}, isEnabled: () => true, fontFamily: "Glyphs", swap: (t: string) => t, unswap: (t: string) => t };
    applySettings(make({ disguiseText: false }));
    expect(set).toHaveBeenCalledWith(false);
    applySettings(make({ disguiseText: true }));
    expect(set).toHaveBeenLastCalledWith(true);
  });

  it("includes the glyph family in the --font fallback", () => {
    window.breezeGlyphs = { set() {}, enable() {}, disable() {}, isEnabled: () => true, fontFamily: "BreezeGlyphs", swap: (t: string) => t, unswap: (t: string) => t };
    applySettings(make());
    expect(root.style.getPropertyValue("--font")).toContain("BreezeGlyphs");
  });

  it("is a no-op for head scripts that are not loaded", () => {
    expect(() => applySettings(make())).not.toThrow();
  });
});
