import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rewriteHtml } from "./rewrite";

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

const pages: Record<string, string> = {
  "https://example.com/": `<!DOCTYPE html><html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'">
    <link rel="stylesheet" href="/main.css">
    <link rel="icon" href="/favicon.ico">
    <script src="/app.js"></script>
    <script type="module" src="/mod.mjs"></script>
    <style>.hero{background:url(/hero.png)}</style>
    </head><body>
    <img src="pic.png" srcset="pic.png 1x, pic@2x.png 2x">
    <a href="/next">next</a>
    <a href="#frag">frag</a>
    <iframe src="/inner"></iframe>
    <script type="module">import { x } from "./dep.mjs"; console.log(x);</script>
    </body></html>`,
  "https://example.com/main.css": `@import "/base.css"; .a{background-image:url("bg.png")}`,
  "https://example.com/base.css": `.b{color:red}`,
  "https://example.com/app.js": `console.log("app")`,
  "https://example.com/mod.mjs": `import "./leaf.mjs"; export const m = 1;`,
  "https://example.com/leaf.mjs": `export const leaf = 2;`,
  "https://example.com/dep.mjs": `export const x = 3;`,
  "https://example.com/inner": `<!DOCTYPE html><html><body>inner</body></html>`,
};

function fakeFetch(url: string): Promise<Response> {
  const body = pages[url];
  if (body !== undefined) {
    return Promise.resolve(
      new Response(body, { status: 200, headers: { "content-type": "text/html" } }),
    );
  }
  // anything else (images, favicon) is binary
  return Promise.resolve(
    new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "content-type": "image/png" },
    }),
  );
}

describe("rewriteHtml (SW-free engine)", () => {
  const objectUrls = new Map<string, Blob>();
  let counter = 0;

  beforeEach(() => {
    counter = 0;
    objectUrls.clear();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL(blob: Blob): string {
        const url = `blob:mock-${counter++}`;
        objectUrls.set(url, blob);
        return url;
      }
      static revokeObjectURL(url: string): void {
        objectUrls.delete(url);
      }
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("swaps subresources for blob URLs, absolutises navigations, drops CSP, injects the runtime", async () => {
    const blobs: string[] = [];
    const out = await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", fakeFetch as FetchImpl, 0, blobs);

    expect(out).not.toMatch(/content-security-policy/i);
    expect(out).not.toContain('href="/main.css"');
    expect(out).not.toContain('src="/app.js"');
    expect(out).not.toContain('src="pic.png"');
    expect(out).not.toContain('src="/inner"');
    expect(out).not.toContain("url(/hero.png)");
    expect(out).toContain('href="https://example.com/next"');
    expect(out).toContain('href="#frag"');
    // every blob referenced actually exists, and is tracked for revocation
    const referenced = [...out.matchAll(/blob:mock-\d+/g)].map((m) => m[0]);
    expect(referenced.length).toBeGreaterThan(6);
    for (const url of new Set(referenced)) {
      expect(objectUrls.has(url), url).toBe(true);
    }
    expect(blobs.length).toBeGreaterThan(6);
    // the in-frame runtime is in place
    expect(out).toContain('"rw:"');
    expect(out).toContain("RewriteXHR");
  });

  it("recursive CSS: @import is inlined as a blob stylesheet", async () => {
    const blobs: string[] = [];
    const out = await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", fakeFetch as FetchImpl, 0, blobs);
    const cssBlobs = [...objectUrls.entries()]
      .filter(([, blob]) => blob.type === "text/css")
      .map(([, blob]) => blob);
    expect(cssBlobs.length).toBeGreaterThanOrEqual(2); // main.css + base.css import
    const texts = await Promise.all(cssBlobs.map((b) => b.text()));
    expect(texts.some((t) => t.includes("blob:mock-"))).toBe(true);
    void out;
  });

  it("module scripts: relative imports are rewritten to blob copies", async () => {
    const blobs: string[] = [];
    await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", fakeFetch as FetchImpl, 0, blobs);
    const jsBlobs = [...objectUrls.values()].filter((b) => b.type === "text/javascript");
    const texts = await Promise.all(jsBlobs.map((b) => b.text()));
    expect(texts.some((t) => t.includes("export const leaf"))).toBe(true);
    expect(texts.some((t) => t.includes("export const x"))).toBe(true);
    // no remaining relative specifier in any blobbed script
    for (const t of texts) {
      expect(t).not.toMatch(/from\s+["']\./);
      expect(t).not.toMatch(/import\s+["']\./);
    }
  });

  it("nested iframe becomes a blob document with the runtime inside", async () => {
    const blobs: string[] = [];
    await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", fakeFetch as FetchImpl, 0, blobs);
    const htmlBlobs = [...objectUrls.values()].filter((b) => b.type === "text/html");
    expect(htmlBlobs.length).toBe(1);
    const inner = await htmlBlobs[0]!.text();
    expect(inner).toContain("inner");
    expect(inner).toContain("RewriteXHR");
  });

  it("strips ad subresources before fetching and injects the blocklist into the runtime", async () => {
    const html = `<!DOCTYPE html><html><head>
      <script src="https://www.googletagmanager.com/gtm.js"></script>
      <link rel="stylesheet" href="https://ads.example.net/x.css">
      </head><body>
      <script src="/app.js"></script>
      <iframe src="https://pagead2.googlesyndication.com/ads.html"></iframe>
      <img src="https://ads.example.net/banner.png">
      <img src="/hero.png">
      <a href="https://www.doubleclick.net/click">buy things</a>
      </body></html>`;
    const fetched: string[] = [];
    const trackingFetch: FetchImpl = (url) => {
      fetched.push(url);
      return fakeFetch(url);
    };
    const out = await rewriteHtml(html, "https://example.com/", trackingFetch, 0, []);

    // Ad elements are gone (or neutralised) and were never fetched. (Bare
    // hostnames legitimately appear in the injected blocklist JSON, so
    // assert on the full element URLs instead.)
    expect(out).not.toContain("https://www.googletagmanager.com/gtm.js");
    expect(out).not.toContain("https://pagead2.googlesyndication.com/ads.html");
    expect(out).not.toContain("ads.example.net/banner.png");
    expect(fetched.some((u) => u.includes("doubleclick") || u.includes("googlesyndication") || u.includes("googletagmanager") || u.includes("ads.example"))).toBe(false);
    expect(out).toContain("data:image/gif;base64");
    // Legitimate content still rewrites normally.
    expect(out).toContain("RewriteXHR");
    // The blocklist reaches the in-frame runtime.
    expect(out).toContain("doubleclick.net");
    expect(out).toContain("isAdHostName");
  });

  it("the injected runtime parses as valid JS", async () => {
    const out = await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", fakeFetch as FetchImpl, 0, []);
    const doc = new DOMParser().parseFromString(out, "text/html");
    const boot = doc.querySelector("script");
    expect(boot?.textContent).toContain("RewriteXHR");
    expect(() => new Function(boot!.textContent!)).not.toThrow();
    // and it must not contain the script close tag or template markers
    expect(boot!.textContent).not.toContain("</script");
    expect(boot!.textContent).not.toContain("${");
  });

  it("a failed subresource fetch leaves the attribute untouched instead of failing the page", async () => {
    const fetchImpl: FetchImpl = (url) =>
      Promise.resolve(new Response("nope", { status: 404 }));
    void fetchImpl;
    const failing: FetchImpl = async (url) => {
      if (url.endsWith("/main.css")) throw new Error("boom");
      return fakeFetch(url);
    };
    const out = await rewriteHtml(pages["https://example.com/"]!, "https://example.com/", failing, 0, []);
    expect(out).toContain('href="/main.css"');
    expect(out).toContain("RewriteXHR");
    void fakeFetch;
  });
});
