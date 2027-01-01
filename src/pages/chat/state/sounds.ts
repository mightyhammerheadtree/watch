// The message ping, as in Discord: a DM, or a mention of you (by name, by a
// role you have, @everyone/@here) or a reminder you set, unless you're already
// looking at that channel, muted it or its server, or set Do Not Disturb. It
// listens on the gateway, which stays up across breeze, so it pings anywhere.
import { parseRoute } from "../../../app/router";
import { isPrivate } from "../../../lib/chat-protocol";
import { tone } from "../voice/tones";
import { onDispatch } from "./gateway";
import { isMuted } from "./selectors";
import { chatStore } from "./store";
import { chatUiStore } from "./ui";

/** Pings closer together than this play once, so a burst of mentions isn't a burst of sound. */
const PING_GAP_MS = 1000;
let lastPing = 0;

onDispatch((dispatch) => {
  if (dispatch.t !== "MESSAGE_CREATE") return;
  const message = dispatch.d;
  const s = chatStore.get();
  const meId = s.me?.id;
  const channel = s.channels[message.channelId];
  if (meId === undefined || !channel || s.myStatus === "dnd") return;

  const forMe = message.mentions.includes(meId);
  // Your own messages never ping, except the reminder you set, which is posted as you.
  if (message.authorId === meId && !forMe) return;
  const myRoles = channel.guildId === null ? [] : (s.members[channel.guildId]?.[meId]?.roles ?? []);
  const wanted = isPrivate(channel) || forMe || message.mentionEveryone || message.mentionRoles.some((role) => myRoles.includes(role));
  if (!wanted) return;
  if (channel.guildId !== null && isMuted(s, "guild", channel.guildId)) return;
  if (isMuted(s, "channel", channel.id) || (channel.parentId !== null && isMuted(s, "channel", channel.parentId))) return;

  const route = parseRoute(location.hash);
  const looking =
    document.visibilityState === "visible" &&
    document.hasFocus() &&
    ((route.name === "chat" && route.channel === String(channel.id)) || chatUiStore.get().threadId === channel.id);
  if (looking) return;

  const now = Date.now();
  if (now - lastPing < PING_GAP_MS) return;
  lastPing = now;
  tone("message");
});
