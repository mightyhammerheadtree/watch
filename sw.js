if (navigator.userAgent.includes("Firefox")) {
  Object.defineProperty(globalThis, "crossOriginIsolated", {
    value: true,
    writable: false,
  });
}
importScripts("./controller/controller.sw.js");

// The controller answers a page it couldn't fetch with a bare text/plain 500.
// Browsers show plain text with `color-scheme: light dark`, so inside breeze's
// dark theme it came out as white text on the frame's white background. Pages
// get it back as a small page in breeze's look instead, with every colour set.
// "try again" is a link to the same page.
const ERROR_PREFIX = "Internal Service Worker Error: ";
// Discord's GlobeEarthIcon (scripts/discord-icons.json), as in the app's sprite.
const GLOBE = "M23 12a11 11 0 1 1-22 0 11 11 0 0 1 22 0Zm-4.16 5.85A9 9 0 0 0 15 3.52V4a3 3 0 0 1-3 3h-.77c-.13 0-.23.1-.23.23A2.77 2.77 0 0 1 8.23 10c-.13 0-.23.1-.23.23v1.52c0 .14.11.25.25.25H13a3 3 0 0 1 3 3v.77c0 .13.1.23.23.23 1.2 0 2.23.77 2.61 1.85ZM3.18 10.18A9 9 0 0 0 11 20.94v-2.7c0-.14-.1-.24-.23-.24h-.65A2.12 2.12 0 0 1 8 15.88c0-.56-.22-1.1-.62-1.5l-4.2-4.2Z";

// Written in breeze's own token names, with its dark and light defaults. THEME_SCRIPT
// replaces them with the app's live values (accent, appearance, font, grid), since
// the page sits in a same-origin frame inside it.
const ERROR_STYLE = `
:root{color-scheme:dark;--bg:#000;--raise-solid:#070707;--raise-2:#0e0e0e;--line-2:rgba(255,255,255,.08);--text:#d4d4d4;--text-bright:#fff;--text-muted:#8a8a8a;--grid-line:rgba(255,255,255,.018);
--accent:#fff;--on-accent:#000;--accent-container:#141414;--accent-ink:#fff;--font:Lexend,system-ui,sans-serif;--font-weight:350}
@media (prefers-color-scheme:light){:root{color-scheme:light;--bg:#f4f4f4;--raise-solid:#fff;--raise-2:#efefef;--line-2:rgba(0,0,0,.08);--text:#262626;--text-bright:#111;--text-muted:#6b6b6b;--grid-line:rgba(0,0,0,.018);
--accent:#111;--on-accent:#fff;--accent-container:#e8e8e8;--accent-ink:#111}}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font-family:var(--font);font-weight:var(--font-weight);font-size:15px;line-height:1.55}
.has-grid body{background-image:linear-gradient(var(--grid-line) 1px,transparent 1px),linear-gradient(90deg,var(--grid-line) 1px,transparent 1px);background-size:14px 14px}
main{width:min(440px,100%);padding:28px;border:1px solid var(--line-2);border-radius:22px;background:var(--raise-solid);text-align:center;box-shadow:0 14px 36px -10px rgba(0,0,0,.35)}
.mark{display:inline-grid;place-items:center;width:48px;height:48px;margin-bottom:14px;border-radius:999px;background:var(--accent-container);color:var(--accent-ink)}
.mark svg{width:24px;height:24px;fill:currentColor}
h1{margin:0 0 6px;color:var(--text-bright);font-size:20px;font-weight:500}
p{margin:0 0 20px;color:var(--text-muted)}
a{display:inline-block;padding:9px 20px;border-radius:999px;background:var(--accent);color:var(--on-accent);font-weight:500;text-decoration:none}
details{margin-top:20px;text-align:left;color:var(--text-muted);font-size:13px}
summary{cursor:pointer;text-align:center;list-style:none}
pre{margin:10px 0 0;padding:12px;border-radius:16px;background:var(--raise-2);color:var(--text);white-space:pre-wrap;word-break:break-word;font:12px/1.5 ui-monospace,monospace}`;

// Copies the app's theme in: its colours (resolved in the app, since many tokens are
// color-mix()es of others), light or dark, the font, the background grid setting and
// the font stylesheet. The app is the top frame (a failed sub-frame of a proxied page
// sits deeper); without breeze's tokens there, the defaults stay.
const THEME_SCRIPT = `try{
const doc=top.document,app=doc.documentElement,css=top.getComputedStyle(app),root=document.documentElement;
if(app!==root&&css.getPropertyValue("--bg").trim()){
const probe=doc.createElement("i");probe.hidden=true;doc.body.append(probe);
for(const name of ["--bg","--raise-solid","--raise-2","--line-2","--text","--text-bright","--text-muted","--grid-line","--accent","--on-accent","--accent-container","--accent-ink"]){probe.style.color="var("+name+")";root.style.setProperty(name,top.getComputedStyle(probe).color)}
probe.remove();
for(const name of ["--font","--font-weight"]){const v=css.getPropertyValue(name).trim();if(v)root.style.setProperty(name,v)}
root.style.colorScheme=css.colorScheme;
root.classList.toggle("has-grid",app.classList.contains("has-grid"));
for(const link of doc.querySelectorAll('link[rel="stylesheet"][href^="https://fonts.googleapis.com/"]'))document.head.append(link.cloneNode());
}}catch(e){}`;

async function readableError(request, response) {
  if (response.status !== 500 || (request.destination !== "document" && request.destination !== "iframe")) return response;
  if (!(response.headers.get("content-type") ?? "").startsWith("text/plain")) return response;
  const text = await response.clone().text();
  if (!text.startsWith(ERROR_PREFIX)) return response;
  const detail = text.slice(ERROR_PREFIX.length).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const html = `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark light"><meta name="viewport" content="width=device-width">
<title>this page didn't load</title><style>${ERROR_STYLE}</style><script>${THEME_SCRIPT}</script>
<main><div class="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill-rule="evenodd" clip-rule="evenodd" d="${GLOBE}"/></svg></div><h1>this page didn't load</h1>
<p>the site didn't answer, or the address is wrong. check it, or give it another go.</p>
<a href="">try again</a>
<details><summary>details</summary><pre>${detail}</pre></details></main>`;
  return new Response(html, { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
}

addEventListener("fetch", (e) => {
  if ($scramjetController.shouldRoute(e)) {
    e.respondWith($scramjetController.route(e).then((response) => readableError(e.request, response)));
  }
});
