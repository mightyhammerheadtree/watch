const test = require("node:test");
const assert = require("node:assert/strict");

const { THEMES } = require("../../src/lib/settings.ts");
const {
  ACCENT_IDS,
  accentInk,
  applyAccent,
  customAccentCss,
  readCustomAccent,
  applyAppearance,
  readAccent,
  readAppearanceChoice,
  resolveAppearance,
} = require("./b.appearance.js");

function storage(entries = {}) {
  return { getItem: (key) => (key in entries ? entries[key] : null) };
}

function fakeDoc() {
  const link = {
    href: "",
    setAttribute(name, value) {
      this[name] = value;
    },
  };
  return {
    link,
    documentElement: { dataset: {}, style: {} },
    getElementById: (id) => (id === "colorlink" ? link : null),
  };
}

test("resolveAppearance follows the system only for the system choice", () => {
  assert.equal(resolveAppearance("system", true), "dark");
  assert.equal(resolveAppearance("system", false), "light");
  assert.equal(resolveAppearance("light", true), "light");
  assert.equal(resolveAppearance("dark", false), "dark");
  assert.equal(resolveAppearance("neon", false), "dark");
});

test("readAppearanceChoice survives missing, corrupt and hostile storage", () => {
  assert.equal(readAppearanceChoice(storage()), "dark");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: "{nope" })), "dark");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: "null" })), "dark");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: '{"appearance":"neon"}' })), "dark");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: '{"appearance":"system"}' })), "system");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: '{"appearance":"dark"}' })), "dark");
  assert.equal(
    readAppearanceChoice({
      getItem() {
        throw new Error("blocked");
      },
    }),
    "dark",
  );
});

test("readAccent prefers saved settings, then the legacy key, and rejects path tricks", () => {
  assert.equal(readAccent(storage()), "default");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"ocean"}' })), "ocean");
  assert.equal(readAccent(storage({ "breeze:theme": "rose" })), "rose");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"../../x"}' })), "default");
  assert.equal(readAccent(storage({ "breeze:theme": "a/b" })), "default");
});

test("applyAppearance sets the resolved appearance and the native color scheme", () => {
  const doc = fakeDoc();
  applyAppearance(doc, "system", true);
  assert.equal(doc.documentElement.dataset.appearance, "dark");
  assert.equal(doc.documentElement.style.colorScheme, "dark");
  applyAppearance(doc, "light", true);
  assert.equal(doc.documentElement.dataset.appearance, "light");
});

test("applyAccent points the accent stylesheet at the theme file", () => {
  const doc = fakeDoc();
  applyAccent(doc, "violet");
  assert.equal(doc.link.href, "/assets/css/colors/violet.css");
});

test("readAccent only accepts accents that have a stylesheet", () => {
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"neon"}' })), "default");
  assert.equal(readAccent(storage({ "breeze:theme": "retired" })), "default");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"neon"}', "breeze:theme": "rose" })), "rose");
});

test("the accents the head script accepts are exactly the themes in settings", () => {
  assert.deepEqual([...ACCENT_IDS].sort(), THEMES.map((theme) => theme.id).sort());
});

test("readCustomAccent only returns a plain hex for the custom accent", () => {
  assert.equal(readCustomAccent(storage({ breeze_settings: '{"theme":"custom","accentColor":"#FF8800"}' })), "#ff8800");
  assert.equal(readCustomAccent(storage({ breeze_settings: '{"theme":"ocean","accentColor":"#ff8800"}' })), "");
  assert.equal(readCustomAccent(storage({ breeze_settings: '{"theme":"custom","accentColor":"red}x{"}' })), "");
  assert.equal(readCustomAccent(storage({ breeze_settings: '{"theme":"custom"}' })), "");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"custom"}' })), "default");
});

test("the custom accent picks readable text for itself", () => {
  assert.equal(accentInk("#ffffff"), "#0a0a0a");
  assert.equal(accentInk("#ffd400"), "#0a0a0a");
  assert.equal(accentInk("#000000"), "#ffffff");
  assert.equal(accentInk("#1a2b8c"), "#ffffff");
  assert.equal(
    customAccentCss("#1a2b8c"),
    ':root,.surface-dark,:root[data-appearance="light"]{--accent:#1a2b8c;--on-accent:#ffffff}',
  );
});
