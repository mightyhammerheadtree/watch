// The emoji picker for the composer and for reactions: search, recent, each
// server's custom emoji, then the unicode categories. Custom emoji from other
// servers show but are disabled without USE_EXTERNAL_EMOJIS.
import { Twemoji } from "./Twemoji";
import { useMemo, useState } from "react";
import { Permission, customReaction, has, parseCustomReaction, type Emoji } from "../../../lib/chat-protocol";
import { apiUrl } from "../common";
import { useChat } from "../state";
import { allEmoji, CATEGORY_LABELS, emojiByChar, recentEmoji, rememberEmoji, searchEmoji, type CategoryId } from "./emoji";
import { Popover, type Anchor } from "./Popover";

export type PickedEmoji = { text: string; reaction: string };

export const customText = (emoji: Pick<Emoji, "name" | "id" | "animated">) => `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;

export function EmojiPicker({
  anchor,
  guildId,
  perms,
  onPick,
  onClose,
}: {
  anchor: Anchor;
  guildId: number | null;
  perms: number;
  onPick: (emoji: PickedEmoji) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const emojis = useChat((s) => s.emojis);
  const guilds = useChat((s) => s.guilds);
  const external = has(perms, Permission.USE_EXTERNAL_EMOJIS);

  const customGroups = useMemo(() => {
    const byGuild = new Map<number, Emoji[]>();
    for (const emoji of Object.values(emojis)) {
      const list = byGuild.get(emoji.guildId) ?? [];
      list.push(emoji);
      byGuild.set(emoji.guildId, list);
    }
    return [...byGuild.entries()]
      .sort(([a], [b]) => (a === guildId ? -1 : b === guildId ? 1 : a - b))
      .map(([id, list]) => ({ guildId: id, name: guilds[id]?.name ?? "Server", list: list.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [emojis, guilds, guildId]);

  const usable = (emoji: Emoji) => emoji.guildId === guildId || external;

  const pick = (picked: PickedEmoji) => {
    rememberEmoji(picked.reaction);
    onPick(picked);
  };

  const pickCustom = (emoji: Emoji) => {
    if (usable(emoji)) pick({ text: customText(emoji), reaction: customReaction(emoji) });
  };

  const q = query.trim().toLowerCase();
  const results = q ? searchEmoji(q, 60) : [];
  const customResults = q ? Object.values(emojis).filter((e) => e.name.toLowerCase().includes(q)).slice(0, 30) : [];
  const recent = q ? [] : recentEmoji();
  const groups = useMemo(() => {
    const out = new Map<CategoryId, ReturnType<typeof allEmoji>>();
    for (const entry of allEmoji()) {
      const list = out.get(entry.category) ?? [];
      list.push(entry);
      out.set(entry.category, list);
    }
    return [...out.entries()];
  }, []);

  const unicodeButton = (char: string, name: string) => (
    <button key={char} type="button" className="emoji-cell" title={`:${name}:`} onClick={() => pick({ text: char, reaction: char })}>
      <Twemoji emoji={char} alt={name.replaceAll("_", " ")} />
    </button>
  );
  const customButton = (emoji: Emoji) => (
    <button
      key={emoji.id}
      type="button"
      className="emoji-cell"
      title={usable(emoji) ? `:${emoji.name}:` : `:${emoji.name}: (needs Use External Emoji here)`}
      disabled={!usable(emoji)}
      onClick={() => pickCustom(emoji)}
    >
      <img src={apiUrl(emoji.url)} alt={`:${emoji.name}:`} loading="lazy" draggable={false} />
    </button>
  );
  const recentButton = (reaction: string) => {
    const custom = parseCustomReaction(reaction);
    if (custom) {
      const emoji = emojis[custom.id];
      return emoji ? customButton(emoji) : null;
    }
    return unicodeButton(reaction, emojiByChar(reaction)?.name ?? "emoji");
  };

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });

  return (
    <Popover anchor={anchor} onClose={onClose} className="emoji-picker surface-dark" label="Emoji picker">
      <input
        className="emoji-search"
        placeholder="find the perfect emoji"
        value={query}
        // Focus lands here so typing searches at once.
        autoFocus
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          const first = customResults.find(usable);
          if (results[0]) pick({ text: results[0].char, reaction: results[0].char });
          else if (first) pickCustom(first);
        }}
      />
      {!q && (
        <nav className="emoji-tabs" aria-label="Emoji categories">
          {recent.length > 0 && <button type="button" onClick={() => jump("emoji-recent")} title="Recent">🕘</button>}
          {customGroups.length > 0 && <button type="button" onClick={() => jump("emoji-custom")} title="Server emoji">⭐</button>}
          {groups.map(([id, list]) => (
            <button key={id} type="button" onClick={() => jump(`emoji-${id}`)} title={CATEGORY_LABELS[id]}>
              {list[0]?.char}
            </button>
          ))}
        </nav>
      )}
      <div className="emoji-scroll">
        {q ? (
          <>
            {customResults.length + results.length === 0 && <p className="emoji-empty">no emoji match "{query}"</p>}
            <div className="emoji-grid">
              {customResults.map(customButton)}
              {results.map((e) => unicodeButton(e.char, e.name))}
            </div>
          </>
        ) : (
          <>
            {recent.length > 0 && (
              <section id="emoji-recent">
                <h4 className="emoji-heading">Recently used</h4>
                <div className="emoji-grid">{recent.map(recentButton)}</div>
              </section>
            )}
            {customGroups.map((group, i) => (
              <section key={group.guildId} id={i === 0 ? "emoji-custom" : undefined}>
                <h4 className="emoji-heading">{group.name}</h4>
                <div className="emoji-grid">{group.list.map(customButton)}</div>
              </section>
            ))}
            {groups.map(([id, list]) => (
              <section key={id} id={`emoji-${id}`}>
                <h4 className="emoji-heading">{CATEGORY_LABELS[id]}</h4>
                <div className="emoji-grid">{list.map((e) => unicodeButton(e.char, e.name))}</div>
              </section>
            ))}
          </>
        )}
      </div>
    </Popover>
  );
}
