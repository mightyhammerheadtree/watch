import { announcementsSuppressed, formatAnnounceDate, hasBreezeData, isFirstVisit, normalizeAnnouncements, seedSeen, shouldAutoOpen, unseenEntries } from "./announcements";

describe("announcements", () => {
  it("normalize keeps well-formed entries and drops broken ones", () => {
    const out = normalizeAnnouncements({
      banner: { id: "b1", text: "  hello  ", href: "https://example.com/x", linkText: "read" },
      entries: [
        { id: "a", title: "A", date: "2026-10-09", items: ["one", "", 3, "two"] },
        { id: "a", title: "duplicate" },
        { id: "", title: "no id" },
        { id: "c", title: "" },
        null,
      ],
    });
    expect(out.banner).toEqual({ id: "b1", text: "hello", link: { href: "https://example.com/x", text: "read" } });
    expect(out.entries.length).toBe(1);
    expect(out.entries[0]!.items).toEqual(["one", "two"]);
    expect(out.entries[0]!.date).toBe("2026-10-09");
  });

  it("versions become the heading and the title becomes the summary", () => {
    const { entries } = normalizeAnnouncements({
      entries: [
        { id: "1", version: "v1.4.0", title: "Faster games" },
        { id: "2", version: "1.3.0" },
        { id: "3", title: "Just a title" },
        { id: "4" },
      ],
    });
    expect(entries.map((e) => e.heading)).toEqual(["v1.4.0", "v1.3.0", "Just a title"]);
    expect(entries[0]!.version).toBe("1.4.0");
    expect(entries[0]!.title).toBe("Faster games");
  });

  it("only https links survive", () => {
    const out = normalizeAnnouncements({
      banner: { id: "b", text: "t", href: "javascript:alert(1)" },
      entries: [
        { id: "a", title: "A", link: { href: "http://insecure.test", text: "x" } },
        { id: "b", title: "B", link: { href: "https://ok.test/p", text: "" } },
      ],
    });
    expect(out.banner!.link).toBeNull();
    expect(out.entries[0]!.link).toBeNull();
    expect(out.entries[1]!.link).toEqual({ href: "https://ok.test/p", text: "ok.test" });
  });

  it("junk input yields an empty, renderable result", () => {
    for (const raw of [null, undefined, 5, "x", [], { entries: "no", banner: 3 }]) {
      expect(normalizeAnnouncements(raw)).toEqual({ banner: null, entries: [] });
    }
  });

  it("unseenEntries returns what is newer than the last seen id", () => {
    const entries = [{ id: "c" }, { id: "b" }, { id: "a" }];
    expect(unseenEntries(entries, "b").map((e) => e.id)).toEqual(["c"]);
    expect(unseenEntries(entries, "c")).toEqual([]);
    expect(unseenEntries(entries, null).length).toBe(3);
    expect(unseenEntries(entries, "gone").length).toBe(3);
  });

  it("formatAnnounceDate renders a short date and rejects junk", () => {
    expect(formatAnnounceDate("2026-10-09")).toBe("Oct 9, 2026");
    expect(formatAnnounceDate("2026-13-01")).toBe("");
    expect(formatAnnounceDate("nope")).toBe("");
  });
});

describe("first visit and auto-open rules", () => {
  const entries = [{ id: "new" }, { id: "old" }];

  function store(initial: Record<string, string>) {
    const data = new Map(Object.entries(initial));
    return {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
    } as Pick<Storage, "length" | "key">;
  }

  it("hasBreezeData ignores the announcement keys and non-breeze keys", () => {
    expect(hasBreezeData(store({}))).toBe(false);
    expect(hasBreezeData(store({ breeze_whatsnew_seen: "x", breeze_banner_dismissed: "y", "breeze:theme": "dark", "breeze.ads.last": "1", other: "1" }))).toBe(false);
    expect(hasBreezeData(store({ breeze_settings: "{}" }))).toBe(true);
  });

  it("hasBreezeData treats unreadable storage as no data", () => {
    const broken = { get length(): number { throw new Error("blocked"); }, key: () => null } as Pick<Storage, "length" | "key">;
    expect(hasBreezeData(broken)).toBe(false);
  });

  it("a first-time visitor is seeded at the newest entry, so later ones announce themselves", () => {
    expect(isFirstVisit(null, store({}))).toBe(true);
    expect(seedSeen(entries, true)).toBe("new");
    expect(seedSeen([], true)).toBeNull();
    expect(seedSeen(entries, false)).toBeNull();
    // Seeded at "new", an entry published later is unseen; "new" itself is not.
    expect(unseenEntries([{ id: "newer" }, ...entries], "new").map((e) => e.id)).toEqual(["newer"]);
    expect(unseenEntries(entries, "new")).toEqual([]);
  });

  it("a visitor with other breeze data but nothing seen is a returning one", () => {
    expect(isFirstVisit(null, store({ breeze_settings: "{}" }))).toBe(false);
    expect(isFirstVisit("old", store({}))).toBe(false);
  });

  const open = { routeName: "home", gamePlayer: false, moviePlayer: false, gamesOpen: false } as const;

  it("suppresses banner and auto-open on the browser and over a player", () => {
    expect(announcementsSuppressed(open)).toBe(false);
    expect(announcementsSuppressed({ ...open, routeName: "browser" })).toBe(true);
    expect(announcementsSuppressed({ ...open, gamePlayer: true })).toBe(true);
    expect(announcementsSuppressed({ ...open, moviePlayer: true })).toBe(true);
    // The games sheet hid the banner on the legacy site too (body.games-open).
    expect(announcementsSuppressed({ ...open, gamesOpen: true })).toBe(true);
  });

  it("auto-opens only for a returning visitor with something unseen", () => {
    expect(shouldAutoOpen({ unseen: 2, firstVisit: false, suppressed: false })).toBe(true);
    expect(shouldAutoOpen({ unseen: 0, firstVisit: false, suppressed: false })).toBe(false);
    expect(shouldAutoOpen({ unseen: 2, firstVisit: true, suppressed: false })).toBe(false);
    expect(shouldAutoOpen({ unseen: 2, firstVisit: false, suppressed: true })).toBe(false);
  });
});
