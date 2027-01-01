import { beforeEach, expect, it, vi } from "vitest";
import type { ChatUser, Message } from "../../../lib/chat-protocol";
import { loadMessages } from "./actions";
import { chatStore, EMPTY_BUCKET, EMPTY_STATE, mergeMessages } from "./store";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("./api", () => ({ get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn(), ChatApiError: class extends Error {} }));

const author: ChatUser = { id: 2, username: "u2", displayName: "U2", bio: "", avatar: null, banner: null, createdAt: 0 };
const message = (id: number, content = `m${id}`): Message => ({
  id,
  channelId: 10,
  authorId: 2,
  type: 0,
  content,
  createdAt: id,
  editedAt: 0,
  pinned: false,
  mentionEveryone: false,
  mentions: [],
  mentionRoles: [],
  attachments: [],
  reactions: [],
  replyTo: 0,
  threadId: 0,
});

beforeEach(() => {
  get.mockReset();
  chatStore.set({ ...EMPTY_STATE, status: "ready", messages: { 10: mergeMessages({ ...EMPTY_BUCKET }, [message(4), message(5, "before the edit")]) } });
});

it("loaded history isn't fetched again", async () => {
  await loadMessages(10);
  expect(get).not.toHaveBeenCalled();
});

it("stale history is replaced by the newest page, with what changed while disconnected", async () => {
  chatStore.set((s) => ({ ...s, messages: { 10: { ...s.messages[10]!, stale: true } } }));
  // While away: 4 was deleted, 5 edited, 6 and 7 sent.
  get.mockResolvedValue([message(5, "edited"), message(6), message(7)].map((m) => ({ ...m, author })));
  await loadMessages(10);
  const bucket = chatStore.get().messages[10]!;
  expect(bucket.ids).toEqual([5, 6, 7]);
  expect(bucket.byId[5]!.content).toBe("edited");
  expect(bucket.stale).toBe(false);
  expect(chatStore.get().users[2]).toEqual(author);
});
