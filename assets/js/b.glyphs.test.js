const test = require("node:test");
const assert = require("node:assert/strict");

const { DEFAULT_SETTINGS, SETTINGS_KEY } = require("../../src/lib/settings.ts");
const { GLYPH_MAP, createGlyphs, readGlyphSetting, swapGlyphs, unswapGlyphs } = require("./b.glyphs.js");

function storage(entries = {}) {
  return { getItem: (key) => (key in entries ? entries[key] : null) };
}

test("swapGlyphs leaves no plain keyword behind", () => {
  const swapped = swapGlyphs("Play unblocked games, Proxy Site");
  assert.equal(swapped.length, "Play unblocked games, Proxy Site".length);
  for (const word of ["game", "proxy", "unblocked", "play", "site"]) {
    assert.ok(!swapped.toLowerCase().includes(word), word);
  }
});

test("swapGlyphs keeps characters it has no lookalike for", () => {
  assert.equal(swapGlyphs("u 42 ñ ?"), "u 42 ñ ?");
});

test("swapGlyphs is idempotent, so re-observed text is left alone", () => {
  const once = swapGlyphs("Basket Random");
  assert.equal(swapGlyphs(once), once);
});

test("every lookalike is a single non-Latin character", () => {
  for (const [latin, glyph] of Object.entries(GLYPH_MAP)) {
    assert.match(latin, /^[A-Za-z]$/);
    assert.equal([...glyph].length, 1);
    assert.doesNotMatch(glyph, /[A-Za-z]/);
  }
});

test("readGlyphSetting defaults on and matches the settings default", () => {
  assert.equal(DEFAULT_SETTINGS.disguiseText, true);
  assert.equal(readGlyphSetting(storage()), true);
  assert.equal(readGlyphSetting(storage({ [SETTINGS_KEY]: "{}" })), true);
  assert.equal(readGlyphSetting(storage({ [SETTINGS_KEY]: "not json" })), true);
  assert.equal(readGlyphSetting(storage({ [SETTINGS_KEY]: '{"disguiseText":false}' })), false);
});

test("unswapGlyphs undoes swapGlyphs", () => {
  const text = "breeze — Settings, Games & Proxy";
  assert.equal(unswapGlyphs(swapGlyphs(text)), text);
});

test("enable leaves <style> text alone in an XHTML document, where tagName is lowercase", () => {
  const { JSDOM } = require("jsdom");
  const dom = new JSDOM(
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><style id="s">:root{--accent:#ff0000}</style></head><body><p id="p">Play games</p></body></html>',
    { contentType: "application/xhtml+xml" },
  );
  const doc = dom.window.document;
  assert.equal(doc.getElementById("s").tagName, "style");
  const glyphs = createGlyphs(doc);
  glyphs.enable();
  assert.equal(doc.getElementById("s").textContent, ":root{--accent:#ff0000}");
  assert.notEqual(doc.getElementById("p").textContent, "Play games");
  glyphs.disable();
});
