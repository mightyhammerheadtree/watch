// The game catalogs, each loaded once and shared by the island's games sheet,
// the home search and the widgets. "games" is the local library; "webports"
// is wasm.rip's feed, cached separately so switching sources never refetches.
import { useEffect } from "react";
import { loadLocalGames, loadWebports, type Game } from "../../lib/games";
import { createStore } from "../../stores/createStore";

export type GamesCatalog = { games: Game[]; status: "loading" | "ready" | "error" };
export type GamesSource = "games" | "webports";

function createCatalog(load: () => Promise<Game[]>) {
  const store = createStore<GamesCatalog>({ games: [], status: "loading" });
  let pending: Promise<void> | null = null;

  function ensure(): void {
    if (pending || store.get().status === "ready") return;
    if (store.get().status === "error") store.set({ games: [], status: "loading" });
    pending = load().then(
      (games) => store.set({ games, status: "ready" }),
      () => store.set({ games: [], status: "error" }),
    ).finally(() => {
      // A failed load is retried by the next component that mounts, or by retryCatalog.
      pending = null;
    });
  }

  function reset(): void {
    pending = null;
    store.set({ games: [], status: "loading" });
  }

  return { store, ensure, reset };
}

const catalogs: Record<GamesSource, ReturnType<typeof createCatalog>> = {
  games: createCatalog(() => loadLocalGames()),
  webports: createCatalog(() => loadWebports()),
};

// `enabled: false` reads whatever is already loaded without starting a fetch.
export function useGamesCatalog(source: GamesSource = "games", enabled = true): GamesCatalog {
  const catalog = catalogs[source];
  useEffect(() => {
    if (enabled) catalog.ensure();
  }, [catalog, enabled]);
  return catalog.store.use((state) => state);
}

/** Tries again after a failed load. */
export function retryCatalog(source: GamesSource): void {
  catalogs[source].ensure();
}

export function resetForTests(): void {
  for (const catalog of Object.values(catalogs)) catalog.reset();
}
