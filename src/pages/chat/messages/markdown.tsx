// Discord-flavoured markdown to React nodes. Never builds HTML strings: every
// piece of user text ends up as a text node, links are http(s) only, and the
// tokens (<@id>, <#id>, <:name:id>, <t:…>) become components that look their
// targets up through the context, so nothing in a message can inject markup.
import { Fragment, useState, type ReactNode } from "react";
import { CUSTOM_EMOJI } from "../../../lib/chat-protocol";
import { renderTwemojiText } from "./Twemoji";

export type MarkdownContext = {
  userName(id: number): string;
  roleName(id: number): { name: string; color?: string } | null;
  channelName(id: number): string | null;
  emojiUrl(id: number, animated: boolean): string;
  onUser?(id: number, event: React.MouseEvent): void;
  onChannel?(id: number): void;
  /** You, for highlighting mentions of yourself. */
  meId?: number;
  myRoles?: number[];
};

type Rule = { re: RegExp; render: (m: RegExpExecArray, ctx: MarkdownContext, key: number) => ReactNode };

const safeUrl = (raw: string): string | null => {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <span
      className={`md-spoiler${shown ? " is-shown" : ""}`}
      role={shown ? undefined : "button"}
      tabIndex={shown ? undefined : 0}
      aria-label={shown ? undefined : "spoiler"}
      onClick={() => setShown(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") setShown(true);
      }}
    >
      <span className="md-spoiler-text">{children}</span>
    </span>
  );
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="md-link" href={href} target="_blank" rel="noopener noreferrer" title={href}>
      {children}
    </a>
  );
}

const TIME_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  t: { timeStyle: "short" },
  T: { timeStyle: "medium" },
  d: { dateStyle: "short" },
  D: { dateStyle: "long" },
  f: { dateStyle: "long", timeStyle: "short" },
  F: { dateStyle: "full", timeStyle: "short" },
};

export function relativeTime(ms: number, now = Date.now()): string {
  const seconds = Math.round((ms - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of units) if (Math.abs(seconds) >= size || unit === "second") return rtf.format(Math.round(seconds / size), unit);
  return "";
}

function timestamp(seconds: number, style = "f"): string {
  const ms = seconds * 1000;
  if (style === "R") return relativeTime(ms);
  return new Date(ms).toLocaleString(undefined, TIME_STYLES[style] ?? TIME_STYLES.f);
}

const URL_CHARS = /https?:\/\/[^\s<]+[^\s<.,:;"')\]!?*_~|]/y;

const INLINE: Rule[] = [
  { re: /\\([\\*_~`|<>[\]()#:@-])/y, render: (m) => m[1] },
  { re: /``([\s\S]+?)``|`([^`\n]+?)`/y, render: (m, _c, key) => <code key={key} className="md-code">{m[1] ?? m[2]}</code> },
  { re: /\|\|([\s\S]+?)\|\|/y, render: (m, ctx, key) => <Spoiler key={key}>{inline(m[1]!, ctx)}</Spoiler> },
  { re: /\*\*\*([\s\S]+?)\*\*\*(?!\*)/y, render: (m, ctx, key) => <strong key={key}><em>{inline(m[1]!, ctx)}</em></strong> },
  { re: /\*\*([\s\S]+?)\*\*(?!\*)/y, render: (m, ctx, key) => <strong key={key}>{inline(m[1]!, ctx)}</strong> },
  { re: /__([\s\S]+?)__(?!_)/y, render: (m, ctx, key) => <u key={key}>{inline(m[1]!, ctx)}</u> },
  { re: /\*(?=\S)([\s\S]*?\S)\*(?!\*)/y, render: (m, ctx, key) => <em key={key}>{inline(m[1]!, ctx)}</em> },
  { re: /_(?=\S)([\s\S]*?\S)_(?![\w_])/y, render: (m, ctx, key) => <em key={key}>{inline(m[1]!, ctx)}</em> },
  { re: /~~([\s\S]+?)~~/y, render: (m, ctx, key) => <s key={key}>{inline(m[1]!, ctx)}</s> },
  {
    re: /\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)>]+)>?\)/y,
    render: (m, ctx, key) => {
      const href = safeUrl(m[2]!);
      return href ? <Link key={key} href={href}>{inline(m[1]!, ctx)}</Link> : m[0];
    },
  },
  {
    re: /<(https?:\/\/[^\s>]+)>/y,
    render: (m, _c, key) => {
      const href = safeUrl(m[1]!);
      return href ? <Link key={key} href={href}>{m[1]}</Link> : m[0];
    },
  },
  {
    re: URL_CHARS,
    render: (m, _c, key) => {
      const href = safeUrl(m[0]);
      return href ? <Link key={key} href={href}>{m[0]}</Link> : m[0];
    },
  },
  {
    re: /<@!?(\d+)>/y,
    render: (m, ctx, key) => {
      const id = Number(m[1]);
      return (
        <span key={key} className={`md-mention${id === ctx.meId ? " is-me" : ""}`} role="button" tabIndex={0} onClick={(event) => ctx.onUser?.(id, event)}>
          @{ctx.userName(id)}
        </span>
      );
    },
  },
  {
    re: /<@&(\d+)>/y,
    render: (m, ctx, key) => {
      const role = ctx.roleName(Number(m[1]));
      if (!role) return <span key={key} className="md-mention">@deleted-role</span>;
      const color = role.color;
      return (
        <span key={key} className="md-mention is-role" style={color ? { color, background: `color-mix(in srgb, ${color} 15%, transparent)` } : undefined}>
          @{role.name}
        </span>
      );
    },
  },
  {
    re: /<#(\d+)>/y,
    render: (m, ctx, key) => {
      const id = Number(m[1]);
      const name = ctx.channelName(id);
      return (
        <span key={key} className="md-mention is-channel" role="button" tabIndex={0} onClick={() => name !== null && ctx.onChannel?.(id)}>
          #{name ?? "unknown"}
        </span>
      );
    },
  },
  {
    re: /<(a?):(\w{2,32}):(\d+)>/y,
    render: (m, ctx, key) => (
      <img key={key} className="md-emoji" src={ctx.emojiUrl(Number(m[3]), m[1] === "a")} alt={`:${m[2]}:`} title={`:${m[2]}:`} draggable={false} loading="lazy" />
    ),
  },
  { re: /<t:(-?\d{1,13})(?::([tTdDfFR]))?>/y, render: (m, _c, key) => <span key={key} className="md-time" title={timestamp(Number(m[1]), "F")}>{timestamp(Number(m[1]), m[2] ?? "f")}</span> },
  { re: /@(everyone|here)\b/y, render: (m, _c, key) => <span key={key} className="md-mention is-everyone">@{m[1]}</span> },
];

// Characters that may start a rule; plain text runs up to the next one.
const SPECIAL = /[\\`|*_~[<@h]/g;

export function inline(text: string, ctx: MarkdownContext): ReactNode[] {
  const out: ReactNode[] = [];
  let buffer = "";
  let i = 0;
  let key = 0;
  const flush = () => {
    if (buffer) out.push(...renderTwemojiText(buffer));
    buffer = "";
  };
  while (i < text.length) {
    let matched = false;
    for (const rule of INLINE) {
      rule.re.lastIndex = i;
      const m = rule.re.exec(text);
      if (!m) continue;
      // Autolinks only start at a word boundary ("xhttp://" is text).
      if (rule.re === URL_CHARS && i > 0 && /\w/.test(text[i - 1]!)) continue;
      flush();
      out.push(<Fragment key={key++}>{rule.render(m, ctx, key)}</Fragment>);
      i += m[0].length;
      matched = true;
      break;
    }
    if (matched) continue;
    SPECIAL.lastIndex = i + 1;
    const next = SPECIAL.exec(text);
    const end = next ? next.index : text.length;
    buffer += text.slice(i, end);
    i = end;
  }
  flush();
  return out;
}

type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; text: string }
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "subtext"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "text"; text: string };

export function blocks(source: string): Block[] {
  const out: Block[] = [];
  const lines = source.split("\n");
  let text: string[] = [];
  const flushText = () => {
    if (text.length) out.push({ kind: "text", text: text.join("\n") });
    text = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^```(\w*)\s*(.*)$/.exec(line);
    if (fence) {
      // A fence closes on a later line ending in ```; an unclosed one is text.
      const rest = [fence[2] ?? ""];
      let j = i + 1;
      let closed = false;
      if (rest[0]!.endsWith("```") && rest[0]!.length >= 3) {
        rest[0] = rest[0]!.slice(0, -3);
        closed = true;
        j = i;
      } else {
        for (; j < lines.length; j++) {
          const l = lines[j]!;
          if (l.trimEnd().endsWith("```")) {
            rest.push(l.trimEnd().slice(0, -3));
            closed = true;
            break;
          }
          rest.push(l);
        }
      }
      if (closed) {
        flushText();
        const body = rest.join("\n").replace(/^\n+|\n+$/g, "");
        out.push({ kind: "code", lang: fence[1] ?? "", text: body });
        i = j;
        continue;
      }
    }
    if (line.startsWith(">>> ")) {
      flushText();
      out.push({ kind: "quote", text: [line.slice(4), ...lines.slice(i + 1)].join("\n") });
      break;
    }
    if (line.startsWith("> ") || line === ">") {
      flushText();
      const quoted = [line.slice(2)];
      while (i + 1 < lines.length && (lines[i + 1]!.startsWith("> ") || lines[i + 1] === ">")) quoted.push(lines[++i]!.slice(2));
      out.push({ kind: "quote", text: quoted.join("\n") });
      continue;
    }
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading) {
      flushText();
      out.push({ kind: "heading", level: heading[1]!.length as 1 | 2 | 3, text: heading[2]! });
      continue;
    }
    const sub = /^-# (.+)$/.exec(line);
    if (sub) {
      flushText();
      out.push({ kind: "subtext", text: sub[1]! });
      continue;
    }
    const bullet = /^\s*[-*] (.+)$/.exec(line);
    const numbered = /^\s*(\d{1,9})\. (.+)$/.exec(line);
    if (bullet || numbered) {
      flushText();
      const ordered = Boolean(numbered);
      const items = [(bullet ?? numbered)![bullet ? 1 : 2]!];
      const start = numbered ? Number(numbered[1]) : 1;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1]!;
        const m = ordered ? /^\s*\d{1,9}\. (.+)$/.exec(nextLine) : /^\s*[-*] (.+)$/.exec(nextLine);
        if (!m) break;
        items.push(m[1]!);
        i++;
      }
      out.push({ kind: "list", ordered, start, items });
      continue;
    }
    text.push(line);
  }
  flushText();
  return out;
}

function withBreaks(text: string, ctx: MarkdownContext): ReactNode[] {
  const lines = text.split("\n");
  return lines.flatMap((line, i) => (i === 0 ? inline(line, ctx) : [<br key={`br${i}`} />, ...inline(line, ctx)]));
}

/** Message content (or a bio) as React nodes. */
export function Markdown({ content, ctx, compact = false }: { content: string; ctx: MarkdownContext; compact?: boolean }) {
  if (compact) return <>{inline(content.replace(/\n+/g, " "), ctx)}</>;
  return (
    <>
      {blocks(content).map((block, i) => {
        switch (block.kind) {
          case "code":
            return (
              <pre key={i} className="md-pre" data-lang={block.lang || undefined}>
                {block.lang && <span className="md-lang">{block.lang}</span>}
                <code>{block.text}</code>
              </pre>
            );
          case "quote":
            return (
              <blockquote key={i} className="md-quote">
                <Markdown content={block.text} ctx={ctx} />
              </blockquote>
            );
          case "heading": {
            const Tag = (["h1", "h2", "h3"] as const)[block.level - 1]!;
            return <Tag key={i} className="md-heading">{inline(block.text, ctx)}</Tag>;
          }
          case "subtext":
            return <small key={i} className="md-subtext">{inline(block.text, ctx)}</small>;
          case "list": {
            const items = block.items.map((item, j) => <li key={j}>{inline(item, ctx)}</li>);
            return block.ordered ? (
              <ol key={i} className="md-list" start={block.start}>
                {items}
              </ol>
            ) : (
              <ul key={i} className="md-list">
                {items}
              </ul>
            );
          }
          default:
            return (
              <span key={i} className="md-text">
                {withBreaks(block.text, ctx)}
              </span>
            );
        }
      })}
    </>
  );
}

const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u;

/** Emoji-only messages (up to 27) render large, like Discord's jumbo emoji. */
export function isJumbo(content: string): boolean {
  const customs = content.match(new RegExp(CUSTOM_EMOJI.source, "g")) ?? [];
  const rest = content.replace(new RegExp(CUSTOM_EMOJI.source, "g"), "").trim();
  if (!rest && !customs.length) return false;
  if (rest && (!EMOJI_ONLY.test(rest) || /^[\d#*\s]+$/.test(rest))) return false;
  const unicodeCount = rest ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(rest.replace(/\s/g, ""))].length : 0;
  return customs.length + unicodeCount <= 27;
}

/** Image and video urls in content, for inline previews. */
export function mediaLinks(content: string): { url: string; kind: "image" | "video" }[] {
  const out: { url: string; kind: "image" | "video" }[] = [];
  // Links in <…> ask not to be previewed, as in Discord; so do links in code.
  const plain = content.replace(/```[\s\S]*?```|`[^`]*`|<https?:\/\/[^>]+>/g, "");
  for (const match of plain.matchAll(/https?:\/\/[^\s<]+[^\s<.,:;"')\]!?*_~|]/g)) {
    const href = safeUrl(match[0]);
    if (!href) continue;
    const path = new URL(href).pathname.toLowerCase();
    if (/\.(png|jpe?g|gif|webp|avif)$/.test(path)) out.push({ url: href, kind: "image" });
    else if (/\.(mp4|webm|mov)$/.test(path)) out.push({ url: href, kind: "video" });
    if (out.length >= 4) break;
  }
  return out;
}
