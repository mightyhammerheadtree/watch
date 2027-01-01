import { describe, expect, it } from "vitest";
import { ChannelType, type Channel } from "../../../lib/chat-protocol";
import { planChannelMove } from "./channelOrder";

const channel = (id: number, extra: Partial<Channel> = {}): Channel => ({
  id,
  type: ChannelType.TEXT,
  guildId: 1,
  name: `c${id}`,
  topic: "",
  parentId: null,
  position: id,
  rateLimit: 0,
  overwrites: [],
  recipientIds: [],
  ownerId: null,
  icon: null,
  lastMessageId: 0,
  lastPinAt: 0,
  threadMessageId: 0,
  archived: false,
  messageCount: 0,
  createdAt: 0,
  ...extra,
});

// Loose: 1, 2. Category 10: 11, 12, 13 (positions with gaps). Category 20: 21. A thread under 11, a channel of another guild.
const channels = [
  channel(1, { position: 0 }),
  channel(2, { position: 1 }),
  channel(10, { type: ChannelType.CATEGORY, position: 0 }),
  channel(11, { parentId: 10, position: 0 }),
  channel(12, { parentId: 10, position: 5 }),
  channel(13, { parentId: 10, position: 9, type: ChannelType.VOICE }),
  channel(20, { type: ChannelType.CATEGORY, position: 1 }),
  channel(21, { parentId: 20, position: 0 }),
  channel(30, { type: ChannelType.THREAD, parentId: 11 }),
  channel(40, { guildId: 2, parentId: 10 }),
];

describe("planChannelMove", () => {
  it("moves within a category with contiguous positions", () => {
    expect(planChannelMove(channels, 1, 13, { kind: "before", targetId: 11 })).toEqual([
      { id: 13, position: 0, parentId: 10 },
      { id: 11, position: 1, parentId: 10 },
      { id: 12, position: 2, parentId: 10 },
    ]);
    expect(planChannelMove(channels, 1, 11, { kind: "after", targetId: 12 })).toEqual([
      { id: 12, position: 0, parentId: 10 },
      { id: 11, position: 1, parentId: 10 },
      { id: 13, position: 2, parentId: 10 },
    ]);
  });

  it("moves across categories, renumbering both", () => {
    expect(planChannelMove(channels, 1, 12, { kind: "before", targetId: 21 })).toEqual([
      { id: 12, position: 0, parentId: 20 },
      { id: 21, position: 1, parentId: 20 },
      { id: 11, position: 0, parentId: 10 },
      { id: 13, position: 1, parentId: 10 },
    ]);
    // Dropped on a category header: to its end.
    expect(planChannelMove(channels, 1, 1, { kind: "into", parentId: 20 })).toEqual([
      { id: 21, position: 0, parentId: 20 },
      { id: 1, position: 1, parentId: 20 },
      { id: 2, position: 0, parentId: null },
    ]);
  });

  it("moves to uncategorised", () => {
    expect(planChannelMove(channels, 1, 21, { kind: "after", targetId: 1 })).toEqual([
      { id: 1, position: 0, parentId: null },
      { id: 21, position: 1, parentId: null },
      { id: 2, position: 2, parentId: null },
      // Category 20 is left empty.
    ]);
    expect(planChannelMove(channels, 1, 11, { kind: "into", parentId: null })).toEqual([
      { id: 1, position: 0, parentId: null },
      { id: 2, position: 1, parentId: null },
      { id: 11, position: 2, parentId: null },
      { id: 12, position: 0, parentId: 10 },
      { id: 13, position: 1, parentId: 10 },
    ]);
  });

  it("reorders categories among themselves only", () => {
    expect(planChannelMove(channels, 1, 10, { kind: "after", targetId: 20 })).toEqual([
      { id: 20, position: 0, parentId: null },
      { id: 10, position: 1, parentId: null },
    ]);
    expect(planChannelMove(channels, 1, 10, { kind: "into", parentId: 20 })).toBeNull();
    expect(planChannelMove(channels, 1, 10, { kind: "before", targetId: 21 })).toBeNull();
  });

  it("returns null for no-op and invalid drops", () => {
    expect(planChannelMove(channels, 1, 12, { kind: "after", targetId: 11 })).toBeNull();
    expect(planChannelMove(channels, 1, 12, { kind: "before", targetId: 12 })).toBeNull();
    expect(planChannelMove(channels, 1, 10, { kind: "before", targetId: 20 })).toBeNull();
    expect(planChannelMove(channels, 1, 30, { kind: "before", targetId: 11 })).toBeNull(); // threads don't move
    expect(planChannelMove(channels, 1, 11, { kind: "before", targetId: 10 })).toBeNull(); // next to a category
    expect(planChannelMove(channels, 1, 11, { kind: "into", parentId: 12 })).toBeNull(); // not a category
    expect(planChannelMove(channels, 1, 40, { kind: "before", targetId: 11 })).toBeNull(); // another server
  });
});
