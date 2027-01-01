// Ctrl/Cmd+K: jump to any channel, DM or server by typing part of its name.
import { useEffect, useMemo, useState } from "react";
import { navigate } from "../../../app/router";
import { ChannelType, Permission, has, isPrivate } from "../../../lib/chat-protocol";
import { Dialog } from "../../../ui/Dialog";
import { Icon, type IconName } from "../../../ui/Icon";
import { channelLabel, channelPerms, chatPath, chatStore, lastChannel, useChat } from "../state";

type Hit = { key: string; label: string; detail: string; icon: IconName; go: () => void };

export function useQuickSwitcherKeys(open: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        open();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Every place you can go, filtered by a query (prefix matches first). */
export function quickHits(query: string): Hit[] {
  const s = chatStore.get();
  const q = query.trim().toLowerCase().replace(/^[#@*]/, "");
  const hits: (Hit & { score: number })[] = [];
  const consider = (hit: Hit, name: string) => {
    const lower = name.toLowerCase();
    const score = !q ? 1 : lower.startsWith(q) ? 3 : lower.includes(q) ? 2 : 0;
    if (score) hits.push({ ...hit, score });
  };
  for (const channel of Object.values(s.channels)) {
    if (channel.type === ChannelType.CATEGORY) continue;
    if (!isPrivate(channel) && !has(channelPerms(s, channel.id), Permission.VIEW_CHANNEL)) continue;
    const label = channelLabel(s, channel);
    const guild = channel.guildId !== null ? s.guilds[channel.guildId]?.name : undefined;
    consider(
      {
        key: `c${channel.id}`,
        label,
        detail: guild ?? "Direct Message",
        icon: channel.type === ChannelType.VOICE ? "volume-high" : channel.type === ChannelType.THREAD ? "thread" : isPrivate(channel) ? "at-sign" : "hash",
        go: () => navigate(chatPath(channel.guildId ?? "dm", channel.id)),
      },
      label,
    );
  }
  for (const guild of Object.values(s.guilds)) {
    consider({ key: `g${guild.id}`, label: guild.name, detail: "Server", icon: "users", go: () => navigate(chatPath(guild.id, lastChannel(guild.id) ?? undefined)) }, guild.name);
  }
  return hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, 12);
}

export function QuickSwitcher({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const channels = useChat((s) => s.channels);
  const hits = useMemo(() => (open ? quickHits(query) : []), [open, query, channels]);
  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
    }
  }, [open]);
  useEffect(() => setSelected(0), [query]);
  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    onClose();
    hit.go();
  };
  return (
    <Dialog open={open} onClose={onClose} title="Find or start a conversation" width={540}>
      <div className="switcher">
        <input
          className="switcher-input"
          value={query}
          placeholder="where would you like to go?"
          aria-label="Search channels, DMs and servers"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setSelected((i) => (i + delta + hits.length) % Math.max(1, hits.length));
            } else if (event.key === "Enter") {
              event.preventDefault();
              go(hits[selected]);
            }
          }}
        />
        <ul className="switcher-list" role="listbox">
          {hits.map((hit, i) => (
            <li key={hit.key} role="option" aria-selected={i === selected}>
              <button type="button" className={i === selected ? "is-active" : undefined} onPointerEnter={() => setSelected(i)} onClick={() => go(hit)}>
                <Icon name={hit.icon} size={16} />
                <span className="switcher-label">{hit.label}</span>
                <span className="switcher-detail">{hit.detail}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && <p className="switcher-empty">nothing matches</p>}
        </ul>
      </div>
    </Dialog>
  );
}
