// The built-in emoji set, parsed on first use, plus "recently used".
import { appStorage } from "../../../lib/storage";
import { EMOJI_CATEGORIES } from "./emoji-data";

export type EmojiEntry = { char: string; name: string; keywords: string; category: CategoryId };
export type CategoryId = keyof typeof EMOJI_CATEGORIES;

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  people: "People",
  nature: "Nature",
  food: "Food & Drink",
  activities: "Activities",
  travel: "Travel & Places",
  objects: "Objects",
  symbols: "Symbols",
  flags: "Flags",
};

let list: EmojiEntry[] | null = null;
let byName: Map<string, EmojiEntry> | null = null;
let byChar: Map<string, EmojiEntry> | null = null;

export function allEmoji(): EmojiEntry[] {
  if (list) return list;
  list = [];
  for (const [category, rows] of Object.entries(EMOJI_CATEGORIES) as [CategoryId, string][]) {
    for (const row of rows.split("\n")) {
      const [char = "", name = "", keywords = ""] = row.split("|");
      list.push({ char, name, keywords, category });
    }
  }
  byName = new Map(list.map((e) => [e.name, e]));
  byChar = new Map(list.map((e) => [e.char, e]));
  // Discord's short names for the common ones, so :smile: and :thumbsup: work.
  for (const [alias, char] of Object.entries(ALIASES)) {
    const entry = byChar.get(char);
    if (entry && !byName.has(alias)) byName.set(alias, entry);
  }
  return list;
}

const ALIASES: Record<string, string> = {
  smile: "😄", grin: "😁", joy: "😂", rofl: "🤣", sweat_smile: "😅", laughing: "😆", wink: "😉", blush: "😊", heart_eyes: "😍",
  kissing_heart: "😘", yum: "😋", stuck_out_tongue: "😛", sunglasses: "😎", smirk: "😏", thinking: "🤔", neutral_face: "😐",
  expressionless: "😑", unamused: "😒", rolling_eyes: "🙄", grimacing: "😬", relieved: "😌", pensive: "😔", sleeping: "😴",
  sob: "😭", cry: "😢", scream: "😱", rage: "😡", angry: "😠", skull: "💀", poop: "💩", clown: "🤡", ghost: "👻", eyes: "👀",
  thumbsup: "👍", "+1": "👍", thumbsdown: "👎", "-1": "👎", ok_hand: "👌", wave: "👋", clap: "👏", pray: "🙏", muscle: "💪",
  raised_hands: "🙌", point_up: "☝️", v: "✌️", fire: "🔥", heart: "❤️", broken_heart: "💔", "100": "💯", tada: "🎉",
  sparkles: "✨", star: "⭐", zap: "⚡", boom: "💥", check: "✅", white_check_mark: "✅", x: "❌", warning: "⚠️", question: "❓",
  exclamation: "❗", rocket: "🚀", trophy: "🏆", crown: "👑", gem: "💎", moneybag: "💰", gift: "🎁", pizza: "🍕", cake: "🎂",
  coffee: "☕", beer: "🍺", video_game: "🎮", dog: "🐶", cat: "🐱", sun: "☀️", moon: "🌙", rainbow: "🌈", flushed: "😳",
  partying_face: "🥳", pleading_face: "🥺", hugging: "🤗", shrug: "🤷", facepalm: "🤦", nerd: "🤓", money_mouth: "🤑", sweat: "😓",
  slight_smile: "🙂", upside_down: "🙃", innocent: "😇", star_struck: "🤩", zany_face: "🤪", yawning_face: "🥱", nauseated_face: "🤢",
};

export const emojiByName = (name: string) => (allEmoji(), byName!.get(name));
export const emojiByChar = (char: string) => (allEmoji(), byChar!.get(char));

/** An exact (or alias) match first, then name prefix, name contains, keyword matches. */
export function searchEmoji(query: string, limit = 40): EmojiEntry[] {
  const q = query.toLowerCase().replace(/^:|:$/g, "").replace(/\s+/g, "_");
  if (!q) return [];
  const exact = emojiByName(q);
  const starts: EmojiEntry[] = [];
  const contains: EmojiEntry[] = [];
  const keyword: EmojiEntry[] = [];
  const spaced = q.replace(/_/g, " ");
  for (const entry of allEmoji()) {
    if (entry === exact) continue;
    if (entry.name.startsWith(q)) starts.push(entry);
    else if (entry.name.includes(q)) contains.push(entry);
    else if (entry.keywords.split(" ").includes(spaced) || entry.keywords.includes(spaced)) keyword.push(entry);
    if (starts.length >= limit) break;
  }
  return [...(exact ? [exact] : []), ...starts, ...contains, ...keyword].slice(0, limit);
}

const RECENT_KEY = "breeze_chat_recent_emoji";
const RECENT_MAX = 24;

/** Recently used emoji, as reaction strings (unicode, or "name:id" for custom). */
export function recentEmoji(): string[] {
  try {
    const saved: unknown = JSON.parse(appStorage().getItem(RECENT_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((e): e is string => typeof e === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string): void {
  const next = [emoji, ...recentEmoji().filter((e) => e !== emoji)].slice(0, RECENT_MAX);
  appStorage().setItem(RECENT_KEY, JSON.stringify(next));
}
