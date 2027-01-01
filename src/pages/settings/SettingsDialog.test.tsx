import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { pageRouteOf, type SettingsSection } from "../../app/router";
import { handlePanicKey, navigation } from "../../app/useDocumentBehaviours";
import { settingsStore, updateSettings } from "../../stores/settings";
import { SettingsDialog } from "./SettingsDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let page: HTMLDivElement;
let opener: HTMLButtonElement;
let root: Root;

async function render(section: SettingsSection) {
  await act(async () => root.render(<SettingsDialog section={section} />));
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Settings"]')!;
const status = () => document.querySelector(".settings-status")!;
const switchFor = (label: string) => document.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${label}"]`)!;
const press = (target: EventTarget, init: KeyboardEventInit) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });

beforeEach(async () => {
  // jsdom has no layout; the Select menu scrolls its highlighted option into view.
  Element.prototype.scrollIntoView ??= () => {};
  page = document.createElement("div");
  page.id = "root";
  opener = document.createElement("button");
  page.append(opener);
  document.body.append(page);
  opener.focus();
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.restoreAllMocks();
});

it("is the legacy dialog: section tabs, the section title, and the page behind made inert", async () => {
  await render("general");
  expect(dialog().getAttribute("aria-modal")).toBe("true");
  expect([...document.querySelectorAll(".settings-tab")].map((tab) => tab.textContent)).toEqual([
    "Account", "General", "Appearance", "Cloaking", "Panic", "Proxy", "Credits",
  ]);
  expect(document.querySelector(".settings-tab.is-active")?.textContent).toBe("General");
  expect(document.activeElement).toBe(document.querySelector(".settings-tab.is-active"));
  expect(document.querySelector(".settings-head-title")?.textContent).toBe("General");
  expect(page.hasAttribute("inert")).toBe(true);

  await act(async () => root.unmount());
  root = createRoot(document.createElement("div"));
  expect(page.hasAttribute("inert")).toBe(false);
  expect(document.activeElement).toBe(opener);
});

it("leaves focus where another dialog put it on the way out (What's new opened from settings)", async () => {
  await render("general");
  const other = document.createElement("button");
  document.body.append(other);
  other.focus();

  await act(async () => root.unmount());
  root = createRoot(document.createElement("div"));
  expect(document.activeElement).toBe(other);
  other.remove();
});

it("tabs switch section in place and Escape returns to the page it covered", async () => {
  location.hash = "#/manga/dex";
  pageRouteOf({ name: "manga", source: "dex" });
  location.hash = "#/settings/general";
  await render("general");
  await act(async () => document.querySelector<HTMLButtonElement>(".settings-tab:nth-child(5)")!.click());
  expect(location.hash).toBe("#/settings/panic");
  await press(dialog(), { key: "Escape" });
  expect(location.hash).toBe("#/manga/dex");
});

it("switches write through the store and say saved; there is no sidebar row", async () => {
  await render("appearance");
  expect(document.querySelector('[role="switch"][aria-label="Keep sidebar open"]')).toBeNull();
  await act(async () => switchFor("Glass").click());
  expect(settingsStore.get().glass).toBe(true);
  expect(switchFor("Glass").getAttribute("aria-checked")).toBe("true");
  expect(status().textContent).toBe("saved");
});

it("records a panic key; Esc cancels recording without closing settings", async () => {
  location.hash = "#/settings/panic";
  await render("panic");
  const keycap = () => document.querySelector<HTMLButtonElement>("#setting-panic-key")!;
  expect(keycap().textContent).toBe("not set");

  await act(async () => keycap().click());
  expect(keycap().textContent).toBe("press a key...");
  await press(keycap(), { key: "Escape" });
  expect(keycap().textContent).toBe("not set");
  expect(location.hash).toBe("#/settings/panic");

  await act(async () => keycap().click());
  // Modifiers alone keep listening; the panic key does not fire meanwhile.
  updateSettings({ panicKey: "Q" });
  const replace = vi.spyOn(navigation, "replace").mockImplementation(() => {});
  await press(keycap(), { key: "Shift", shiftKey: true });
  expect(handlePanicKey(new KeyboardEvent("keydown", { key: "q" }))).toBe(false);
  await press(keycap(), { key: "k", ctrlKey: true, shiftKey: true });
  expect(settingsStore.get().panicKey).toBe("Ctrl+Shift+K");
  expect(keycap().textContent).toBe("Ctrl+Shift+K");
  expect(status().textContent).toBe("panic key set to Ctrl+Shift+K");
  expect(replace).not.toHaveBeenCalled();

  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Clear panic key"]')!.click());
  expect(settingsStore.get().panicKey).toBe("");
  expect(status().textContent).toBe("panic key cleared");
});

it("commits text on blur and says when the text was thrown away", async () => {
  await render("proxy");
  const input = document.querySelector<HTMLInputElement>("#setting-wisp")!;
  const type = (value: string) =>
    act(async () => {
      input.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("http://nope");
  // Not saved per keystroke.
  expect(status().textContent).toBe("");
  await act(async () => input.blur());
  expect(status().textContent).toBe("that isn't a ws:// or wss:// url");
  expect(status().classList.contains("is-error")).toBe(true);
  expect(input.value).toBe("");

  await type("wss://example.com/wisp/");
  await press(input, { key: "Enter" });
  expect(settingsStore.get().wispServer).toBe("wss://example.com/wisp/");
  expect(status().textContent).toBe("saved — reload to reconnect the proxy");
});

it("the custom font field shows only for Custom and turns away a bad family", async () => {
  await render("appearance");
  expect(document.querySelector("#setting-custom-font")).toBeNull();
  await act(async () => updateSettings({ font: "custom", customFont: "" }));
  const input = document.querySelector<HTMLInputElement>("#setting-custom-font")!;
  const type = (value: string) =>
    act(async () => {
      input.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("Inter&display=block");
  await act(async () => input.blur());
  expect(status().textContent).toBe("letters, numbers and spaces only");
  expect(status().classList.contains("is-error")).toBe(true);
  expect(settingsStore.get().customFont).toBe("");

  await type("Space Grotesk");
  await press(input, { key: "Enter" });
  expect(settingsStore.get().customFont).toBe("Space Grotesk");
  expect(status().textContent).toBe("font applied");
  await act(async () => updateSettings({ font: "lexend", customFont: "" }));
});

it("Escape still closes after a text field commits on Enter, and Tab comes back into the panel", async () => {
  location.hash = "#/movies";
  pageRouteOf({ name: "movies" });
  location.hash = "#/settings/cloaking";
  await render("cloaking");
  const input = document.querySelector<HTMLInputElement>("#setting-cloak-title")!;
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Classes");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(input, { key: "Enter" });
  expect(settingsStore.get().cloakTitle).toBe("Classes");
  // The field blurred, so focus is outside the panel.
  expect(dialog().contains(document.activeElement)).toBe(false);
  await press(document.body, { key: "Tab" });
  expect(dialog().contains(document.activeElement)).toBe(true);
  (document.activeElement as HTMLElement).blur();
  await press(document.body, { key: "Escape" });
  expect(location.hash).toBe("#/movies");
});

it("an open dropdown takes Escape before the dialog", async () => {
  location.hash = "#/settings/general";
  await render("general");
  const trigger = document.querySelector<HTMLButtonElement>("#setting-engine")!;
  await act(async () => trigger.click());
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  await press(trigger, { key: "Escape" });
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(location.hash).toBe("#/settings/general");
});

it("a cloak preset fills the title and icon", async () => {
  await render("cloaking");
  const trigger = document.querySelector<HTMLButtonElement>("#setting-cloak-preset")!;
  await act(async () => trigger.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent === "Google Docs")!;
  await act(async () => option.click());
  expect(settingsStore.get()).toMatchObject({ cloakTitle: "Google Docs", cloakIcon: "https://icons.duckduckgo.com/ip3/docs.google.com.ico" });
  expect(status().textContent).toBe("disguised as Google Docs");
  expect(document.querySelector<HTMLInputElement>("#setting-cloak-title")?.value).toBe("Google Docs");
});

it("a launch mode change from the dialog launches at once and reports a blocked popup", async () => {
  vi.spyOn(window, "open").mockReturnValue(null);
  await render("cloaking");
  await act(async () => document.querySelector<HTMLButtonElement>("#setting-launch-mode")!.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent === "blob")!;
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  await act(async () => option.click());
  expect(settingsStore.get().launchMode).toBe("blob");
  expect(status().textContent).toBe("popup blocked — allow popups for this site");
});

it("credits link the Discord invite with the sprite icon", async () => {
  await render("credits");
  const join = document.querySelector<HTMLAnchorElement>(".settings-credits-join")!;
  expect(join.href).toBe("https://discord.gg/6VDYQNR6fW");
  expect(join.querySelector("use")?.getAttribute("href")).toMatch(/sprite\.svg#discord$/);
});
