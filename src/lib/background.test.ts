import { applyBackground } from "./background";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings";

const make = (patch: object) => sanitizeSettings({ ...DEFAULT_SETTINGS, ...patch });
const root = document.documentElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="backdrop" hidden></div>';
  root.classList.remove("has-backdrop");
});

describe("applyBackground", () => {
  it("paints a url background and sets the dim", async () => {
    await applyBackground(make({ background: "https://example.org/a.jpg", backgroundDim: 50 }));
    const layer = document.getElementById("backdrop")!;
    expect(layer.style.backgroundImage).toContain("https://example.org/a.jpg");
    expect(layer.hidden).toBe(false);
    expect(root.classList.contains("has-backdrop")).toBe(true);
    expect(root.style.getPropertyValue("--backdrop-dim")).toBe("0.5");
  });

  it("clears the layer when the background is removed", async () => {
    await applyBackground(make({ background: "https://example.org/b.jpg" }));
    await applyBackground(make({ background: "" }));
    expect(document.getElementById("backdrop")!.hidden).toBe(true);
    expect(root.classList.contains("has-backdrop")).toBe(false);
  });

  it("no-ops when #backdrop is missing", async () => {
    document.body.innerHTML = "";
    await expect(applyBackground(make({ background: "https://example.org/c.jpg" }))).resolves.toBeUndefined();
    expect(root.classList.contains("has-backdrop")).toBe(false);
  });
});
