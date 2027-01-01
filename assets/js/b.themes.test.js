const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { THEMES } = require("../../src/lib/settings.ts");

const dir = path.join(__dirname, "..", "css", "colors");

function luminance(hex) {
  const channels = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function tokens(block) {
  return {
    accent: /--accent:\s*(#[0-9a-f]{6})/i.exec(block)?.[1],
    on: /--on-accent:\s*(#[0-9a-f]{6})/i.exec(block)?.[1],
  };
}

test("every theme file defines dark and light accents with readable text on them", () => {
  for (const theme of THEMES) {
    const css = fs.readFileSync(path.join(dir, `${theme.id}.css`), "utf8");
    const dark = /:root,\s*\.surface-dark\s*\{([^}]*)\}/.exec(css)?.[1];
    const light = /:root\[data-appearance="light"\]\s*\{([^}]*)\}/.exec(css)?.[1];
    assert.ok(dark && light, `${theme.id} needs both blocks`);

    const darkTokens = tokens(dark);
    const lightTokens = tokens(light);
    assert.equal(darkTokens.accent?.toLowerCase(), theme.swatch[0].toLowerCase(), `${theme.id} dark swatch`);
    assert.equal(lightTokens.accent?.toLowerCase(), theme.swatch[1].toLowerCase(), `${theme.id} light swatch`);
    assert.ok(contrast(darkTokens.accent, darkTokens.on) >= 4.5, `${theme.id} dark contrast`);
    assert.ok(contrast(lightTokens.accent, lightTokens.on) >= 4.5, `${theme.id} light contrast`);
  }
});
