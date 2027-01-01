// Pure helpers for the games UI. Kept free of DOM so they stay testable.
import { asset } from "./asset";

export type Game = {
  id: string;
  name: string;
  path: string;
  img?: string;
  webportUrl?: string;
  source: "games" | "webports";
};

export type LoadToken = { request: number; grid: number };

export function createLoadTracker() {
  let request = 0;
  let grid = 0;
  return {
    begin(append: boolean): LoadToken {
      request += 1;
      if (!append) grid += 1;
      return { request, grid };
    },
    isCurrentRequest(token: LoadToken): boolean {
      return token.request === request;
    },
    ownsGrid(token: LoadToken): boolean {
      return token.grid === grid;
    },
  };
}

export function gameLabel(game: { id: string; name?: string }): string {
  return game.name || game.id;
}

function launcherEscape(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

// The game's own page with a <base> pointing back at where it came from, so its
// scripts and assets load from there as ordinary requests. Nothing is framed:
// a filter that blocks page and frame addresses has no address to block.
export function gameStandaloneHtml(html: string, url: string): string {
  const base = `<base href="${launcherEscape(url)}">`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + base + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return html.slice(0, at) + base + html.slice(at);
}

// Fallback for a game whose page cannot be read (another site's webport): a
// page that is nothing but the game in a full-window frame.
export function gameLauncherHtml(name: string, url: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${launcherEscape(name)}</title>
<style>html,body{height:100%;margin:0;background:#000}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
</head>
<body>
<iframe src="${launcherEscape(url)}" title="${launcherEscape(name)}" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>
</body>
</html>
`;
}

export function gameLauncherFileName(name: string): string {
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${slug || "game"}.html`;
}

export function summarize(total: unknown, query: string): string {
  const count = Number(total) || 0;
  const noun = count === 1 ? "game" : "games";

  if (!query) return count === 0 ? "no games" : `${count} ${noun}`;
  if (count === 0) return `no games match "${query}"`;
  return `${count} ${noun} for "${query}"`;
}

// ---- loaders ------------------------------------------------------------

const WEBPORTS_BASE = "https://wasm.rip/";

function resolveWebportUrl(url: unknown): string | undefined {
  if (typeof url !== "string" || !url) return undefined;
  try {
    return new URL(url, WEBPORTS_BASE).href;
  } catch {
    return undefined;
  }
}

// games.json carries root-absolute cover art ("/assets/img/games/x.png"), which
// breaks when the app is served from a sub-path or the about:blank launcher.
// Re-root it on the document like every other app url.
function localArt(img: unknown): string | undefined {
  if (typeof img !== "string" || !img) return undefined;
  return /^[a-z][a-z0-9+.-]*:/i.test(img) ? img : asset(img.replace(/^\/+/, ""));
}

export function mapLocalGames(raw: unknown): Game[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): Game[] => {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string") return [];
    const img = localArt(entry.img);
    return [{ id: entry.id, name: String(entry.name ?? ""), path: String(entry.path ?? ""), ...(img ? { img } : {}), source: "games" }];
  });
}

// wasm.rip lists other sites' webports. Their urls may be relative to that
// host, and they are always played through the proxy because they are another
// origin (so `path` stays empty and `webportUrl` is what opens).
//
// Ids are namespaced "wp:<id>" so favourites and recents (which key on the id
// alone) can never collide with a local game. The feed is not unique by id
// either (two different games both carry 31), so a repeat takes its play url
// as a suffix: stable across loads, unlike an ordinal.
export function mapWebports(raw: unknown): Game[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((entry): Game[] => {
    if (!entry || typeof entry !== "object") return [];
    // The live feed uses numeric ids; the old code passed them through, so
    // accept a string or a finite number and normalise to a string.
    const rawId: unknown = entry.id;
    const bare = typeof rawId === "string" ? rawId : typeof rawId === "number" && Number.isFinite(rawId) ? String(rawId) : "";
    if (!bare) return [];
    const webportUrl = resolveWebportUrl(entry.gameUrl);
    let id = `wp:${bare}`;
    if (seen.has(id)) id = `${id}:${webportUrl ?? seen.size}`;
    seen.add(id);
    return [
      {
        id,
        name: String(entry.name ?? ""),
        path: "",
        img: resolveWebportUrl(entry.imageUrl),
        webportUrl,
        source: "webports",
      },
    ];
  });
}

export async function loadLocalGames(): Promise<Game[]> {
  const res = await fetch(asset("assets/json/games.json"));
  if (!res.ok) throw new Error("failed to load game list");
  return mapLocalGames(await res.json());
}

export async function loadWebports(): Promise<Game[]> {
  const res = await fetch(WEBPORTS_BASE + "games.json");
  if (!res.ok) throw new Error("failed to load webports");
  return mapWebports(await res.json());
}
