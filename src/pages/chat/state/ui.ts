// Client-only UI state the chat's parts share: the one context menu, the
// profile popout, side panels, dialogs, the narrow-screen drawer.
import { formatRoute, navigate, type Route } from "../../../app/router";
import { createStore } from "../../../stores/createStore";
import type { IconName } from "../../../ui/Icon";
import { appStorage } from "../../../lib/storage";

export type MenuEntry =
  | { label: string; icon?: IconName; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | { label: string; checked: boolean; onSelect: () => void }
  | { label: string; submenu: MenuEntry[] }
  | { separator: true };

export type ChatDialog =
  | { kind: "createGuild" }
  | { kind: "invite"; channelId: number }
  | { kind: "guildSettings"; guildId: number; tab?: string }
  | { kind: "channelSettings"; channelId: number; tab?: string }
  | { kind: "createChannel"; guildId: number; parentId: number | null; type: number }
  | { kind: "createGroupDm" }
  /** userId opens that account in the Users tab. */
  | { kind: "staff"; tab?: string; userId?: number };

export type ChatUiState = {
  menu: { x: number; y: number; entries: MenuEntry[] } | null;
  profile: { userId: number; guildId: number | null; x: number; y: number } | null;
  memberListOpen: boolean;
  threadId: number | null;
  search: { guildId: number | null; channelId: number | null; query: string } | null;
  jumpTo: { channelId: number; messageId: number } | null;
  sidebarOpen: boolean;
  dialog: ChatDialog | null;
  /** One short status line at the bottom of the chat (errors in the danger colour). */
  toast: { message: string; error: boolean; seq: number } | null;
};

const MEMBER_LIST_KEY = "breeze_chat_member_list";

export const chatUiStore = createStore<ChatUiState>({
  menu: null,
  profile: null,
  memberListOpen: appStorage().getItem(MEMBER_LIST_KEY) !== "0",
  threadId: null,
  search: null,
  jumpTo: null,
  sidebarOpen: false,
  dialog: null,
  toast: null,
});

export const useChatUi = <U,>(select: (state: ChatUiState) => U): U => chatUiStore.use(select);

const patch = (next: Partial<ChatUiState>) => chatUiStore.set((state) => ({ ...state, ...next }));

export function openMenu(event: { clientX: number; clientY: number; preventDefault(): void }, entries: MenuEntry[]): void {
  event.preventDefault();
  if (!entries.length) return;
  patch({ menu: { x: event.clientX, y: event.clientY, entries } });
}

export const closeMenu = (): void => patch({ menu: null });

export function openProfile(userId: number, guildId: number | null, anchor: { clientX: number; clientY: number } | DOMRect): void {
  const point = "clientX" in anchor ? { x: anchor.clientX, y: anchor.clientY } : { x: anchor.right + 8, y: anchor.top };
  patch({ profile: { userId, guildId, ...point }, menu: null });
}

export const closeProfile = (): void => patch({ profile: null });

export function toggleMemberList(): void {
  const open = !chatUiStore.get().memberListOpen;
  patch({ memberListOpen: open });
  appStorage().setItem(MEMBER_LIST_KEY, open ? "1" : "0");
}

export const openThread = (threadId: number | null): void => patch({ threadId, search: threadId === null ? chatUiStore.get().search : null });
export const openSearch = (search: ChatUiState["search"]): void => patch({ search, threadId: search ? null : chatUiStore.get().threadId });
export const setSidebarOpen = (sidebarOpen: boolean): void => patch({ sidebarOpen });
export const openDialog = (dialog: ChatUiState["dialog"]): void => patch({ dialog, menu: null });
export const closeDialog = (): void => patch({ dialog: null });
export const clearJump = (): void => patch({ jumpTo: null });

let toastSeq = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
/** Shows a status line for a few seconds; pass an Error (or error: true) for failures. */
export function notify(message: unknown, error = message instanceof Error): void {
  const text = message instanceof Error ? message.message : String(message);
  const seq = ++toastSeq;
  patch({ toast: { message: text, error, seq } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (chatUiStore.get().toast?.seq === seq) patch({ toast: null });
  }, error ? 5000 : 2500);
}

/** Runs an action, reporting a failure as a toast instead of an unhandled rejection. */
export function attempt(action: () => Promise<unknown>, done?: string): void {
  action().then(
    () => done && notify(done),
    (error: unknown) => notify(error instanceof Error ? error : new Error("something went wrong"), true),
  );
}

/** Where the pointer last pressed, so a menu item can open things at the menu's spot. */
export const lastPointer = { x: 0, y: 0 };
if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (event) => {
      lastPointer.x = event.clientX;
      lastPointer.y = event.clientY;
    },
    { capture: true, passive: true },
  );
  window.addEventListener("contextmenu", (event) => {
    lastPointer.x = event.clientX;
    lastPointer.y = event.clientY;
  }, { capture: true, passive: true });
}

/** The route for a space ("dm" or a guild id) and optional channel. */
export function chatPath(space: "dm" | number, channelId?: number): Route {
  return channelId ? { name: "chat", space: String(space), channel: String(channelId) } : space === "dm" ? { name: "chat" } : { name: "chat", space: String(space) };
}

/**
 * Shows a message in its channel (navigating there) and asks the list to scroll to it.
 * `replace` swaps the current history entry instead, for a message link that opened the page.
 */
export function jumpToMessage(channelId: number, messageId: number, space: "dm" | number, replace = false): void {
  patch({ jumpTo: { channelId, messageId } });
  if (replace) location.replace(formatRoute(chatPath(space, channelId)));
  else navigate(chatPath(space, channelId));
}

const LAST_CHANNEL_KEY = "breeze_chat_last_channels";

function lastChannels(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(appStorage().getItem(LAST_CHANNEL_KEY) || "{}");
    return saved && typeof saved === "object" ? (saved as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function rememberChannel(guildId: number, channelId: number): void {
  const map = lastChannels();
  if (map[guildId] === channelId) return;
  map[guildId] = channelId;
  appStorage().setItem(LAST_CHANNEL_KEY, JSON.stringify(map));
}

export function lastChannel(guildId: number): number | null {
  const id = lastChannels()[guildId];
  return typeof id === "number" ? id : null;
}
