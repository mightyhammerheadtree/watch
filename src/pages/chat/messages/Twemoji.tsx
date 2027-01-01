import { useState, type ReactNode } from "react";

const TWEMOJI_BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@v17.0.3/assets/svg/";

/** Twemoji's file name: code points joined by "-"; FE0F is dropped except inside ZWJ sequences, as Twemoji names them. */
function twemojiCodepoints(emoji: string): string {
  const points = Array.from(emoji, (char) => char.codePointAt(0)!.toString(16));
  return (emoji.includes("\u200d") ? points : points.filter((point) => point !== "fe0f")).join("-");
}

export function Twemoji({ emoji, alt, className }: { emoji: string; alt: string; className?: string }) {
  const [available, setAvailable] = useState(true);
  if (!available) return <span className={className} role="img" aria-label={alt}>{emoji}</span>;
  return (
    <img
      className={className}
      src={`${TWEMOJI_BASE}${twemojiCodepoints(emoji)}.svg`}
      alt={alt}
      draggable={false}
      onError={() => setAvailable(false)}
    />
  );
}

const EMOJI_SEQUENCE = /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*(?:[\u{E0020}-\u{E007E}]+\u{E007F})?)/gu;

export function renderTwemojiText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(EMOJI_SEQUENCE)) {
    const index = match.index;
    if (index > offset) out.push(text.slice(offset, index));
    const emoji = match[0];
    out.push(<Twemoji key={index} emoji={emoji} alt={emoji} className="twemoji" />);
    offset = index + emoji.length;
  }
  if (offset < text.length) out.push(text.slice(offset));
  return out.length ? out : [text];
}
