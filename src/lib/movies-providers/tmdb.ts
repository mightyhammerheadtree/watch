// TMDB client for the static build: the visitor's own API key from
// Settings > Proxy (tmdbKey), fetched through the static network chain.
// The hosted build used a server-side TMDB_API_KEY; there is none here.

import { settingsStore } from "../../stores/settings";
import { __fetch } from "./net";

const BASE = "https://api.themoviedb.org/3";

export async function tmdb(path: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const key = settingsStore.get().tmdbKey.trim();
  if (!key) {
    const error = new Error(
      "TMDB needs your API key in Settings > Proxy > TMDB API key (the static build has no server key)",
    );
    (error as { status?: number }).status = 503;
    throw error;
  }
  const url = new URL(BASE + path);
  url.searchParams.set("api_key", key);
  for (const [name, value] of Object.entries(params)) {
    if (value != null) url.searchParams.set(name, String(value));
  }
  const response = await __fetch(url.href);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const error = new Error(`TMDB ${response.status}: ${body}`);
    (error as { status?: number }).status = response.status;
    throw error;
  }
  return response.json();
}
