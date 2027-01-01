// The words in the games panel when there is no list to show, lowercase like
// the legacy status lines. `null` means the list speaks for itself.
export function gamesStatus(
  status: "loading" | "ready" | "error",
  source: "games" | "webports",
  shown: number,
  query: string,
): string | null {
  const noun = source === "webports" ? "webports" : "games";
  if (status === "loading") return `loading ${noun}…`;
  if (status === "error") return `couldn’t load ${noun}.`;
  if (shown > 0) return null;
  const needle = query.trim();
  return needle ? `no ${noun} match “${needle}”.` : `no ${noun} yet.`;
}
