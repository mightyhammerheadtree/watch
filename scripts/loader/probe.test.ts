import { expect, test } from "bun:test";
import { probeList, probeOne } from "./probe.mjs";

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A connect() whose servers answer with `answers[url]`: a status line, "refuse", "hang" or "drop" (no socket). */
function fakeConnect(answers: Record<string, string>) {
  const asked: { url: string; host: string; port: number; request: string }[] = [];
  const closed: string[] = [];
  const connect = async (url: string) => {
    const answer = answers[url] ?? "drop";
    if (answer === "drop") throw new Error("wisp: socket error");
    return {
      open(host: string, port: number) {
        const entry = { url, host, port, request: "" };
        asked.push(entry);
        const chunks = answer === "refuse" || answer === "hang" ? [] : [enc.encode(answer.slice(0, 6)), enc.encode(`${answer.slice(6)}\r\nContent-Length: 2\r\n\r\nhi`)];
        return {
          write: (bytes: Uint8Array) => (entry.request += dec.decode(bytes)),
          read: () => {
            if (answer === "hang") return new Promise<Uint8Array | null>(() => {});
            if (answer === "refuse") return Promise.reject(new Error("wisp: refused (0x41)"));
            return Promise.resolve(chunks.shift() ?? null);
          },
          close: () => {},
        };
      },
      close: () => closed.push(url),
    };
  };
  return { connect, asked, closed };
}

const TEST = "http://raw.githack.com/o/r/main/m.json";

test("a server that carries the request works, and its socket is closed after", async () => {
  const { connect, asked, closed } = fakeConnect({ "wss://a/wind/": "HTTP/1.1 200 OK" });
  expect(await probeOne("wss://a/wind/", TEST, { connect })).toBe(200);
  expect(asked[0]).toMatchObject({ host: "raw.githack.com", port: 80 });
  expect(asked[0].request).toStartWith("GET /o/r/main/m.json HTTP/1.1\r\nHost: raw.githack.com\r\n");
  expect(closed).toEqual(["wss://a/wind/"]);
});

test("a socket that opens but cannot reach the host does not work; any answer from the host does", async () => {
  const { connect } = fakeConnect({ "wss://r/wind/": "refuse", "wss://n/wind/": "HTTP/1.1 404 Not Found" });
  await expect(probeOne("wss://r/wind/", TEST, { connect })).rejects.toThrow();
  expect(await probeOne("wss://n/wind/", TEST, { connect })).toBe(404);
});

test("a server that never answers fails after the timeout", async () => {
  const { connect } = fakeConnect({ "wss://h/wind/": "hang" });
  await expect(probeOne("wss://h/wind/", TEST, { connect, timeout: 20 })).rejects.toThrow("timeout");
});

test("the list is asked in order, one at a time, and the first working one is reported before the rest are done", async () => {
  const { connect, asked } = fakeConnect({ "wss://b/wind/": "HTTP/1.1 301 Moved", "wss://d/wind/": "HTTP/1.1 200 OK" });
  const reports: { ok: string[]; done: boolean }[] = [];
  const ok = await probeList(["wss://a/wind/", "wss://b/wind/", "wss://c/wind/", "wss://d/wind/"], TEST, (r: { ok: string[]; done: boolean }) => reports.push(r), { connect });
  expect(ok).toEqual(["wss://b/wind/", "wss://d/wind/"]);
  expect(asked.map((a) => a.url)).toEqual(["wss://b/wind/", "wss://d/wind/"]);
  expect(reports.map((r) => [r.ok.length, r.done])).toEqual([[0, false], [1, false], [1, false], [2, true]]);
});

test("an empty list is reported done at once", async () => {
  const reports: unknown[] = [];
  expect(await probeList([], TEST, (r: unknown) => reports.push(r))).toEqual([]);
  expect(reports).toEqual([{ ok: [], bad: [], done: true }]);
});
