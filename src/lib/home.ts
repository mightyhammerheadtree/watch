export const SEARCH_SPLASHES: string[] = [
  "hi there",
  "high thighs sold separately",
  "share with friends!",
  "windy day out eh?",
  "i use arch btw",
  "127.0.0.1",
  "youtube.com",
  "play.geforcenow.com",
  "google.com",
  "nowgg.fun",
  "loading... (just kidding)",
  "100%",
  "welcome to math class",
  "happy friday!",
  "tuff",
  "minecraft.net",
  "eaglercraft.net",
  "best proxy of all time",
  "fancy some more?",
  "we have manga too..",
  "wanna watch a movie?",
  "what are we doing today, boss?",
];

// The placeholder text on the home search box. `random` is injectable so a
// test can pin the choice.
export function pickSplashText(random: () => number = Math.random): string {
  return SEARCH_SPLASHES[Math.floor(random() * SEARCH_SPLASHES.length)]!;
}

// ---- home widgets ----------------------------------------------------------
// The copy is English and lowercase like the rest of the site, so the words
// are formatted in English; only the 12 or 24 hour clock follows the locale.

const space = (text: string) => text.replace(/\s/g, " ");

/** "tuesday, oct 20" */
export function clockDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" }).format(date).toLowerCase();
}

/** "2:14 pm" or "14:14", whichever clock `locale` (by default the visitor's) uses. */
export function clockTime(date: Date, locale?: string): string {
  const { hourCycle } = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
  const twelve = hourCycle === "h11" || hourCycle === "h12";
  const format = new Intl.DateTimeFormat(twelve ? "en-US" : "en-GB", { hour: twelve ? "numeric" : "2-digit", minute: "2-digit", hour12: twelve });
  return space(format.format(date)).toLowerCase();
}

const VERBS: Record<"game" | "movie" | "tv" | "manga", string> = { game: "played", movie: "watched", tv: "watched", manga: "read" };

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "played yesterday", "watched 3 hours ago". A missing time (0) gives the verb alone. */
export function playedAgo(kind: keyof typeof VERBS, at: number, now: number = Date.now()): string {
  const verb = VERBS[kind];
  if (!at) return verb;
  const elapsed = Math.max(0, now - at);
  const words = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    // Days count calendar days from now's midnight, so 26 hours ago at 2pm is "yesterday".
    const count = unit === "day"
      ? Math.round((startOfDay(now) - startOfDay(at)) / size)
      : Math.floor(elapsed / size);
    if (count >= 1) return `${verb} ${words.format(-count, unit)}`;
  }
  return `${verb} just now`;
}

function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}
