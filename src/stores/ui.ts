import type { Game } from "../lib/games";
import { createStore } from "./createStore";

// title is the movie's or the show's; image is its poster, for "jump back in".
export type MoviePlayerRequest = { type: "movie" | "tv"; id: number; title: string; season?: number; episode?: number; image?: string };

export type UiState = {
  /** The island's games sheet. */
  gamesOpen: boolean;
  gamePlayer: Game | null;
  moviePlayer: MoviePlayerRequest | null;
  whatsNewOpen: boolean;
  /** How to sign in on roblox.com, shown when the island opens it. */
  robloxGuideOpen: boolean;
};

const INITIAL: UiState = { gamesOpen: false, gamePlayer: null, moviePlayer: null, whatsNewOpen: false, robloxGuideOpen: false };

export const uiStore = createStore<UiState>(INITIAL);

export const useUi = <U,>(select: (state: UiState) => U): U => uiStore.use(select);

export const setGamesOpen = (gamesOpen: boolean) => uiStore.set((s) => (s.gamesOpen === gamesOpen ? s : { ...s, gamesOpen }));
export const openGame = (gamePlayer: Game) => uiStore.set((s) => ({ ...s, gamePlayer }));
export const closeGame = () => uiStore.set((s) => ({ ...s, gamePlayer: null }));
export const openMovie = (moviePlayer: MoviePlayerRequest) => uiStore.set((s) => ({ ...s, moviePlayer }));
export const closeMovie = () => uiStore.set((s) => ({ ...s, moviePlayer: null }));
export const setWhatsNew = (whatsNewOpen: boolean) => uiStore.set((s) => ({ ...s, whatsNewOpen }));
export const setRobloxGuide = (robloxGuideOpen: boolean) => uiStore.set((s) => ({ ...s, robloxGuideOpen }));

export function resetForTests(): void {
  uiStore.set(INITIAL);
}
