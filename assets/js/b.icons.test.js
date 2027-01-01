// Icons are rendered by <Icon/> (src/ui/Icon.tsx) from the Discord icon sprite.
// This guards the sprite itself: every icon name the React source or the
// entry page refers to has to exist in sprite.svg.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const sprite = fs.readFileSync(path.join(root, "assets/icons/discord/sprite.svg"), "utf8");

function sourceFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

test("every icon the app and the page can ask for exists in the sprite", () => {
  const used = new Set();

  const iconSource = fs.readFileSync(path.join(root, "src/ui/Icon.tsx"), "utf8");
  const list = iconSource.match(/ICON_NAMES\s*=\s*\[([\s\S]*?)\]\s*as const/);
  assert.ok(list, "ICON_NAMES not found in src/ui/Icon.tsx");
  for (const match of list[1].matchAll(/"([a-z0-9-]+)"/g)) used.add(match[1]);

  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const match of html.matchAll(/sprite\.svg#([a-z0-9-]+)/g)) used.add(match[1]);

  for (const file of sourceFiles(path.join(root, "src"))) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/<Icon\b[^>]*?\bname="([a-z0-9-]+)"/g)) used.add(match[1]);
    for (const match of text.matchAll(/sprite\.svg#([a-z0-9-]+)/g)) used.add(match[1]);
  }

  assert.ok(used.size > 20, `only found ${used.size} icon names`);
  for (const name of used) {
    assert.ok(sprite.includes(`<symbol id="${name}"`), `sprite is missing ${name}`);
  }
});
