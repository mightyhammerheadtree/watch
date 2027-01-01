// Swaps Latin letters in rendered text for Cyrillic lookalikes, so extensions
// that scan the DOM for keywords (page text, the title, tooltips, labels) find
// no plain matches while the page reads the same. Loaded as a blocking script
// in <head>: the observer is live before the body is parsed, so static markup
// is rewritten before a content script's document_end or idle scan. Like
// b.appearance.js it reads the raw saved setting itself. Typed input values
// are never touched, and turning it off restores the original text.

const GLYPH_SETTINGS_KEY = "breeze_settings";

// Only pairs that are indistinguishable in ordinary sans-serif faces.
const GLYPH_MAP = {
  a: "а", c: "с", e: "е", i: "і", j: "ј", o: "о",
  p: "р", s: "ѕ", x: "х", y: "у",
  A: "А", B: "В", C: "С", E: "Е", H: "Н", I: "І",
  J: "Ј", K: "К", M: "М", O: "О", P: "Р", S: "Ѕ",
  T: "Т", X: "Х",
};
const GLYPH_PATTERN = new RegExp(`[${Object.keys(GLYPH_MAP).join("")}]`, "g");
const GLYPH_ATTRIBUTES = ["title", "placeholder", "aria-label", "alt"];
const GLYPH_SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "TEMPLATE"]);

// Several UI fonts (Lexend, Lato, Poppins...) have no Cyrillic, so the swapped
// letters fall through to this family. Google's `text=` subset carries just
// these glyphs. src/app/applySettings.ts puts the family into the font stack.
const GLYPH_FONT_FAMILY = '"Montserrat"';
const GLYPH_FONT_URL =
  "https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500;600;700&text=" +
  encodeURIComponent(Object.values(GLYPH_MAP).join("")) +
  "&display=swap";

const GLYPH_REVERSE = Object.fromEntries(Object.entries(GLYPH_MAP).map(([latin, glyph]) => [glyph, latin]));
const GLYPH_REVERSE_PATTERN = new RegExp(`[${Object.keys(GLYPH_REVERSE).join("")}]`, "g");

function swapGlyphs(text) {
  return text.replace(GLYPH_PATTERN, (char) => GLYPH_MAP[char]);
}

// Only for Breeze's own strings: real Cyrillic text would be mangled.
function unswapGlyphs(text) {
  return text.replace(GLYPH_REVERSE_PATTERN, (char) => GLYPH_REVERSE[char]);
}

// On unless explicitly switched off.
function readGlyphSetting(storage) {
  try {
    const saved = JSON.parse(storage.getItem(GLYPH_SETTINGS_KEY) || "{}");
    return !(saved && saved.disguiseText === false);
  } catch {
    return true;
  }
}

function createGlyphs(doc) {
  const NodeFilter = doc.defaultView.NodeFilter;
  // Original values, so switching off can put back exactly what was there.
  const texts = new WeakMap();
  const attrs = new WeakMap();
  let observer = null;

  function excluded(element) {
    return (
      GLYPH_SKIP_TAGS.has(element.tagName.toUpperCase()) ||
      element.isContentEditable ||
      element.getAttribute("data-glyphs") === "off"
    );
  }

  function insideExcluded(node) {
    for (let element = node.nodeType === 1 ? node : node.parentElement; element; element = element.parentElement) {
      if (excluded(element)) return true;
    }
    return false;
  }

  function swapText(node) {
    const next = swapGlyphs(node.data);
    if (next === node.data) return;
    texts.set(node, node.data);
    node.data = next;
  }

  function swapAttributes(element) {
    for (const name of GLYPH_ATTRIBUTES) {
      const value = element.getAttribute(name);
      if (value === null) continue;
      const next = swapGlyphs(value);
      if (next === value) continue;
      const saved = attrs.get(element) || {};
      saved[name] = value;
      attrs.set(element, saved);
      element.setAttribute(name, next);
    }
  }

  function walk(root, visit) {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.nodeType === 1 && excluded(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let node = walker.currentNode; node; node = walker.nextNode()) visit(node);
  }

  function sweep(root) {
    if (insideExcluded(root)) return;
    walk(root, (node) => (node.nodeType === 3 ? swapText(node) : swapAttributes(node)));
  }

  function handle(records) {
    for (const record of records) {
      if (record.type === "childList") {
        record.addedNodes.forEach((node) => {
          if (node.nodeType === 1 || node.nodeType === 3) sweep(node);
        });
      } else if (!insideExcluded(record.target)) {
        if (record.type === "characterData") swapText(record.target);
        else swapAttributes(record.target);
      }
    }
    // Drop the records our own rewrites just queued.
    observer?.takeRecords();
  }

  function loadFont() {
    if (!doc.head || doc.head.querySelector("link[data-glyph-font]")) return;
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = GLYPH_FONT_URL;
    link.setAttribute("data-glyph-font", "");
    doc.head.appendChild(link);
  }

  function enable() {
    if (observer) return;
    loadFont();
    sweep(doc.documentElement);
    observer = new doc.defaultView.MutationObserver(handle);
    observer.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: GLYPH_ATTRIBUTES,
    });
  }

  function disable() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
    walk(doc.documentElement, (node) => {
      if (node.nodeType === 3) {
        const original = texts.get(node);
        // Skip nodes the app has rewritten since; they hold no swapped text.
        if (original !== undefined && node.data === swapGlyphs(original)) node.data = original;
        texts.delete(node);
        return;
      }
      const saved = attrs.get(node);
      if (!saved) return;
      for (const [name, original] of Object.entries(saved)) {
        if (node.getAttribute(name) === swapGlyphs(original)) node.setAttribute(name, original);
      }
      attrs.delete(node);
    });
  }

  return {
    enable,
    disable,
    set: (on) => (on ? enable() : disable()),
    isEnabled: () => Boolean(observer),
  };
}

if (typeof window !== "undefined") {
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  const glyphs = createGlyphs(document);
  if (readGlyphSetting(storage || { getItem: () => null })) glyphs.enable();
  window.breezeGlyphs = { ...glyphs, fontFamily: GLYPH_FONT_FAMILY, swap: swapGlyphs, unswap: unswapGlyphs };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    GLYPH_ATTRIBUTES,
    GLYPH_FONT_FAMILY,
    GLYPH_MAP,
    createGlyphs,
    readGlyphSetting,
    swapGlyphs,
    unswapGlyphs,
  };
}
