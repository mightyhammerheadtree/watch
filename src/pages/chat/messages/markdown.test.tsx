import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { isJumbo, Markdown, mediaLinks, type MarkdownContext } from "./markdown";

const ctx: MarkdownContext = {
  userName: (id) => (id === 7 ? "alice" : "someone"),
  roleName: (id) => (id === 3 ? { name: "mods", color: "#ff0000" } : null),
  channelName: (id) => (id === 9 ? "general" : null),
  emojiUrl: (id) => `/e/${id}`,
  meId: 7,
};

const html = (content: string) => renderToStaticMarkup(<Markdown content={content} ctx={ctx} />);

describe("message markdown", () => {
  it("never turns message text into markup", () => {
    const out = html('<img src=x onerror="alert(1)"> <script>alert(1)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;script&gt;");
  });

  it("only links http(s)", () => {
    expect(html("[click](javascript:alert(1))")).not.toContain("href");
    const safe = html("[docs](https://example.com/a) and https://example.com/b");
    expect(safe).toContain('href="https://example.com/a"');
    expect(safe).toContain('href="https://example.com/b"');
    expect(safe).toContain('rel="noopener noreferrer"');
  });

  it("renders Discord's inline syntax", () => {
    const out = html("**b** *i* __u__ ~~s~~ `c` ||sp||");
    expect(out).toContain("<strong>b</strong>");
    expect(out).toContain("<em>i</em>");
    expect(out).toContain("<u>u</u>");
    expect(out).toContain("<s>s</s>");
    expect(out).toContain('<code class="md-code">c</code>');
    expect(out).toContain("md-spoiler");
  });

  it("leaves code blocks and code spans unparsed", () => {
    const out = html("```js\nconst a = **not bold** <@7>\n```");
    expect(out).toContain('data-lang="js"');
    expect(out).toContain("**not bold** &lt;@7&gt;");
    expect(html("`**x**`")).toContain("**x**");
  });

  it("resolves mentions, roles, channels and custom emoji, and marks mentions of you", () => {
    const out = html("<@7> <@&3> <#9> <:wave:12> @everyone");
    expect(out).toContain("@alice");
    expect(out).toContain("is-me");
    expect(out).toContain("@mods");
    expect(out).toContain("#general");
    expect(out).toContain('src="/e/12"');
    expect(out).toContain("is-everyone");
  });

  it("builds blocks: quotes, headings, lists", () => {
    const out = html("# Title\n> quoted\n- one\n- two\n1. first");
    expect(out).toContain('<h1 class="md-heading">Title</h1>');
    expect(out).toContain("<blockquote");
    expect(out).toMatch(/<ul class="md-list"><li>one<\/li><li>two<\/li><\/ul>/);
    expect(out).toContain('<ol class="md-list" start="1">');
  });
});

describe("message helpers", () => {
  it("jumbo emoji only for emoji-only messages", () => {
    expect(isJumbo("🔥🔥")).toBe(true);
    expect(isJumbo("<:wave:12> 😄")).toBe(true);
    expect(isJumbo("hi 🔥")).toBe(false);
    expect(isJumbo("123")).toBe(false);
  });

  it("previews direct media links, not <suppressed> or code", () => {
    const links = mediaLinks("look https://x.test/a.png <https://x.test/b.png> `https://x.test/c.png` https://x.test/d.mp4 https://x.test/page");
    expect(links).toEqual([
      { url: "https://x.test/a.png", kind: "image" },
      { url: "https://x.test/d.mp4", kind: "video" },
    ]);
  });
});
