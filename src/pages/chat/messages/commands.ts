// Slash commands: the built-in list, parsing what was typed into option
// values, and running them. The composer shows the list and option hints
// (Composer.tsx); everything here is plain data and functions.
import { ChannelType, LIMITS, Permission, has, type Channel, type ChatUser, type Role } from "../../../lib/chat-protocol";
import {
  banMember,
  channelPerms,
  chatStore,
  createReminder,
  createThread,
  deleteOverwrite,
  fetchBans,
  guildPerms,
  kickMember,
  openDm,
  openThread,
  purgeMessages,
  rolesOf,
  sendMessage,
  setMyNick,
  setOverwrite,
  unbanMember,
  updateChannel,
  updateMember,
  warnMember,
  type ChatState,
} from "../state";
import { formatDuration } from "../common";

export type OptionType = "user" | "role" | "channel" | "text" | "integer" | "duration" | "choice";

export type CommandOption = {
  name: string;
  type: OptionType;
  description: string;
  required?: boolean;
  /** The last text option takes the rest of the line. */
  choices?: string[];
  min?: number;
  max?: number;
};

export type Values = Record<string, unknown> & {
  user?: ChatUser;
  role?: Role;
  channel?: Channel;
};

export type CommandContext = { channel: Channel; state: ChatState };

export type CommandResult = { send?: string; notice?: string; reactions?: string[]; navigate?: string; poll?: { question: string; answers: string[]; allowMulti: boolean; durationMinutes: number } } | void;

export type Command = {
  name: string;
  description: string;
  options: CommandOption[];
  /** Server channels only. */
  guildOnly?: boolean;
  /** Needed (in this channel) to see and run it. */
  permission?: number;
  run(ctx: CommandContext, values: Values): Promise<CommandResult> | CommandResult;
};

// ---- parsing ----

const UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };

/** "90s", "10m", "1h30m", "2d", "1w"; a bare number is minutes. Seconds, or null. */
export function parseDuration(text: string): number | null {
  const clean = text.trim().toLowerCase();
  if (/^\d+$/.test(clean)) return Number(clean) * 60;
  const parts = [...clean.matchAll(/(\d+)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|weeks?)/g)];
  if (!parts.length || parts.map((p) => p[0]).join("").replace(/\s/g, "") !== clean.replace(/\s/g, "")) return null;
  return parts.reduce((sum, p) => sum + Number(p[1]) * UNITS[p[2]![0]!]!, 0);
}

/** Splits on spaces, keeping "quoted phrases" together (quotes dropped). */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const match of text.matchAll(/"([^"]*)"|(\S+)/g)) tokens.push(match[1] ?? match[2]!);
  return tokens;
}

/** The command typed so far: name and the raw text after it. Null when the text isn't a command. */
export function splitCommand(text: string): { name: string; rest: string } | null {
  const match = /^\/([a-z]*)(?:\s([\s\S]*))?$/i.exec(text);
  if (!match) return null;
  return { name: match[1]!.toLowerCase(), rest: match[2] ?? "" };
}

export function availableCommands(channel: Channel, s: ChatState = chatStore.get()): Command[] {
  const perms = channelPerms(s, channel.id);
  return COMMANDS.filter((c) => (!c.guildOnly || channel.guildId !== null) && (!c.permission || has(perms, c.permission)));
}

export function findCommand(name: string, channel: Channel, s: ChatState = chatStore.get()): Command | undefined {
  return availableCommands(channel, s).find((c) => c.name === name);
}

/** The people an option can name here: server members, or in DMs the recipients and your friends. */
export function peopleHere(channel: Channel, s: ChatState): ChatUser[] {
  const ids =
    channel.guildId !== null
      ? Object.keys(s.members[channel.guildId] ?? {}).map(Number)
      : [...new Set([...channel.recipientIds, ...Object.values(s.relationships).filter((r) => r.type === 1).map((r) => r.userId)])];
  return ids.map((id) => s.users[id]).filter((u): u is ChatUser => Boolean(u));
}

function matchUser(words: string, channel: Channel, s: ChatState): ChatUser | undefined {
  const name = words.replace(/^@/, "").toLowerCase();
  const people = peopleHere(channel, s);
  const nick = (u: ChatUser) => (channel.guildId === null ? "" : (s.members[channel.guildId]?.[u.id]?.nick ?? "").toLowerCase());
  return people.find((u) => u.username === name) ?? people.find((u) => nick(u) === name || u.displayName.toLowerCase() === name);
}

function matchRole(words: string, channel: Channel, s: ChatState): Role | undefined {
  if (channel.guildId === null) return undefined;
  const name = words.replace(/^@/, "").toLowerCase();
  return rolesOf(s, channel.guildId).find((r) => !r.everyone && r.name.toLowerCase() === name);
}

function matchChannel(words: string, channel: Channel, s: ChatState): Channel | undefined {
  const name = words.replace(/^#/, "").toLowerCase();
  return Object.values(s.channels).find((c) => c.guildId === channel.guildId && c.guildId !== null && c.name === name);
}

export type Parsed = { values: Values } | { error: string };

/**
 * Reads option values from the text after the command name. Names with
 * spaces (nicknames, roles) match greedily: the longest run of words that
 * names someone wins. The last text option takes whatever is left.
 */
export function parseOptions(command: Command, rest: string, channel: Channel, s: ChatState = chatStore.get()): Parsed {
  let tokens = tokenize(rest);
  const values: Values = {};
  for (let i = 0; i < command.options.length; i++) {
    const option = command.options[i]!;
    const last = i === command.options.length - 1;
    if (!tokens.length) {
      if (option.required) return { error: `/${command.name} needs ${option.name}: ${option.description}` };
      continue;
    }
    if (option.type === "text") {
      // The last text option takes the rest, quotes and all; an earlier one takes one token.
      if (last) {
        values[option.name] = restAfter(rest, tokenize(rest).length - tokens.length);
        tokens = [];
      } else values[option.name] = tokens.shift();
      continue;
    }
    if (option.type === "user" || option.type === "role" || option.type === "channel") {
      const find = option.type === "user" ? matchUser : option.type === "role" ? matchRole : matchChannel;
      let found: unknown;
      let used = 0;
      for (let n = tokens.length; n >= 1 && !found; n--) {
        found = find(tokens.slice(0, n).join(" "), channel, s);
        if (found) used = n;
      }
      if (!found) {
        if (!option.required) continue;
        return { error: `no ${option.type} called "${tokens[0]}" here` };
      }
      values[option.name] = found;
      if (option.name !== option.type) values[option.type] = found as never;
      tokens = tokens.slice(used);
      continue;
    }
    const token = tokens[0]!;
    if (option.type === "integer") {
      const value = Number(token);
      if (!Number.isInteger(value)) {
        if (!option.required) continue;
        return { error: `${option.name} should be a whole number` };
      }
      if ((option.min !== undefined && value < option.min) || (option.max !== undefined && value > option.max)) {
        return { error: `${option.name} is ${option.min}–${option.max}` };
      }
      values[option.name] = value;
    } else if (option.type === "duration") {
      const value = token === "off" ? 0 : parseDuration(token);
      if (value === null) {
        if (!option.required) continue;
        return { error: `${option.name} should be a duration like 10m, 2h or 1d` };
      }
      values[option.name] = value;
    } else if (option.type === "choice") {
      const value = token.toLowerCase();
      if (!option.choices?.includes(value)) return { error: `${option.name} is one of ${option.choices?.join(", ")}` };
      values[option.name] = value;
    }
    tokens.shift();
  }
  if (tokens.length) return { error: `/${command.name} doesn't take "${tokens.join(" ")}"` };
  return { values };
}

/** The raw text after the first `skip` tokens, so a final text option keeps its spacing and quotes. */
function restAfter(text: string, skip: number): string {
  let index = 0;
  const pattern = /"[^"]*"|\S+/g;
  for (let i = 0; i < skip; i++) {
    const match = pattern.exec(text);
    if (!match) return "";
    index = match.index + match[0].length;
  }
  return text.slice(index).trim();
}

/** Which option the caret is on, for the hint: the count of finished words, capped at the last option. */
export function activeOption(command: Command, rest: string): number {
  if (!command.options.length) return -1;
  const finished = tokenize(rest).length - (rest && !/\s$/.test(rest) ? 1 : 0);
  return Math.min(Math.max(0, finished), command.options.length - 1);
}

// ---- the commands ----

const reason = (description = "Why (shown in the audit log)"): CommandOption => ({ name: "reason", type: "text", description });
const target: CommandOption = { name: "user", type: "user", description: "Who", required: true };

const asSeconds = (seconds: number) => formatDuration(seconds);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

function guildOf(ctx: CommandContext): number {
  if (ctx.channel.guildId === null) throw new Error("that only works in a server");
  return ctx.channel.guildId;
}

/** Checks you outrank them before asking the server, for a clearer message. */
function mustOutrank(ctx: CommandContext, user: ChatUser): number {
  const guildId = guildOf(ctx);
  const s = ctx.state;
  const guild = s.guilds[guildId]!;
  const meId = s.me?.id ?? 0;
  if (user.id === meId) throw new Error("you can't do that to yourself");
  if (user.id === guild.ownerId) throw new Error("nobody can do that to the owner");
  if (!s.members[guildId]?.[user.id]) throw new Error(`${user.username} isn't in this server`);
  return guildId;
}

/** The parent channel whose @everyone permissions /lock changes (threads lock their parent). */
function lockTarget(ctx: CommandContext): Channel {
  const channel = ctx.channel.type === ChannelType.THREAD && ctx.channel.parentId ? ctx.state.channels[ctx.channel.parentId] : ctx.channel;
  if (!channel || channel.guildId === null) throw new Error("that only works in a server channel");
  return channel;
}

const SEND = Permission.SEND_MESSAGES | Permission.SEND_MESSAGES_IN_THREADS;

export const COMMANDS: Command[] = [
  // ---- everyday ----
  {
    name: "shrug",
    description: "Appends ¯\\_(ツ)_/¯ to your message",
    options: [{ name: "message", type: "text", description: "Your message" }],
    run: (_, v) => ({ send: `${v.message ?? ""} ¯\\\\\\_(ツ)\\_/¯`.trim() }),
  },
  {
    name: "tableflip",
    description: "Appends (╯°□°)╯︵ ┻━┻ to your message",
    options: [{ name: "message", type: "text", description: "Your message" }],
    run: (_, v) => ({ send: `${v.message ?? ""} (╯°□°)╯︵ ┻━┻`.trim() }),
  },
  {
    name: "unflip",
    description: "Appends ┬─┬ノ( º _ ºノ) to your message",
    options: [{ name: "message", type: "text", description: "Your message" }],
    run: (_, v) => ({ send: `${v.message ?? ""} ┬─┬ノ( º \\_ ºノ)`.trim() }),
  },
  {
    name: "me",
    description: "Says it as an action, in italics",
    options: [{ name: "message", type: "text", description: "What you do", required: true }],
    run: (_, v) => ({ send: `_${String(v.message)}_` }),
  },
  {
    name: "spoiler",
    description: "Hides your message until it's clicked",
    options: [{ name: "message", type: "text", description: "The spoiler", required: true }],
    run: (_, v) => ({ send: `||${String(v.message)}||` }),
  },
  {
    name: "nick",
    description: "Changes your nickname in this server",
    guildOnly: true,
    options: [{ name: "nickname", type: "text", description: "Leave empty to reset" }],
    async run(ctx, v) {
      const nick = String(v.nickname ?? "").slice(0, LIMITS.nickname);
      const guildId = guildOf(ctx);
      const perms = guildPerms(ctx.state, guildId);
      if (!has(perms, Permission.CHANGE_NICKNAME) && !has(perms, Permission.MANAGE_NICKNAMES)) throw new Error("you can't change your nickname here");
      await setMyNick(guildId, nick);
      return { notice: nick ? `your nickname is now ${nick}` : "nickname reset" };
    },
  },
  {
    name: "msg",
    description: "Sends someone a direct message",
    options: [target, { name: "message", type: "text", description: "What to say", required: true }],
    async run(_, v) {
      const user = v.user!;
      const channelId = await openDm(user.id);
      await sendMessage(channelId, String(v.message));
      return { navigate: `#/chat/dm/${channelId}`, notice: `sent to ${user.username}` };
    },
  },
  {
    name: "thread",
    description: "Starts a thread in this channel",
    guildOnly: true,
    permission: Permission.CREATE_THREADS,
    options: [{ name: "name", type: "text", description: "The thread's name", required: true }],
    async run(ctx, v) {
      if (ctx.channel.type === ChannelType.THREAD) throw new Error("threads can't have threads");
      const thread = await createThread(ctx.channel.id, String(v.name).slice(0, 100));
      openThread(thread.id);
    },
  },
  {
    name: "poll",
    description: "Creates an interactive poll",
    options: [{ name: "question", type: "text", description: "Question | option | option … (2 to 10 options)", required: true }],
    run(_, v) {
      const [question, ...answers] = String(v.question)
        .split("|")
        .map((part) => part.trim())
        .filter(Boolean);
      if (!question || answers.length < 2 || answers.length > 10) throw new Error("write it as: /poll question | option | option (2 to 10 options)");
      return { poll: { question, answers, allowMulti: false, durationMinutes: 0 } };
    },
  },
  {
    name: "roll",
    description: "Rolls dice, like 2d6 or d20",
    options: [{ name: "dice", type: "text", description: "NdS, e.g. 2d6 (default 1d6)" }],
    run(_, v) {
      const match = /^(\d*)d(\d+)$/i.exec(String(v.dice ?? "1d6").trim());
      const count = match ? Number(match[1] || 1) : 0;
      const sides = match ? Number(match[2]) : 0;
      if (!match || count < 1 || count > 20 || sides < 2 || sides > 1000) throw new Error("roll 1–20 dice of 2–1000 sides, like 2d6");
      const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
      const total = rolls.reduce((a, b) => a + b, 0);
      return { send: `🎲 rolled ${count}d${sides}: **${count > 1 ? `${rolls.join(" + ")} = ${total}` : total}**` };
    },
  },
  {
    name: "flip",
    description: "Flips a coin",
    options: [],
    run: () => ({ send: `🪙 flipped a coin: **${pick(["heads", "tails"])}**` }),
  },
  {
    name: "remind",
    description: "Reminds you here later",
    options: [
      { name: "in", type: "duration", description: "When, like 10m, 2h, 1d", required: true },
      { name: "what", type: "text", description: "What to remind you of", required: true },
    ],
    async run(ctx, v) {
      const seconds = Number(v.in);
      if (seconds < 60) throw new Error("reminders are at least a minute away");
      await createReminder(ctx.channel.id, String(v.what), seconds);
      return { notice: `I'll remind you here in ${asSeconds(seconds)}` };
    },
  },

  // ---- moderation ----
  {
    name: "warn",
    description: "Warns a member; they see the reason",
    guildOnly: true,
    permission: Permission.MODERATE_MEMBERS,
    options: [target, { ...reason("What they did (they'll see this)"), required: true }],
    async run(ctx, v) {
      const guildId = mustOutrank(ctx, v.user!);
      const { count, timedOut } = await warnMember(guildId, v.user!.id, String(v.reason));
      return { notice: `${v.user!.username} warned (${count} warning${count === 1 ? "" : "s"})${timedOut ? " and timed out" : ""}` };
    },
  },
  {
    name: "timeout",
    description: "Stops a member talking for a while",
    guildOnly: true,
    permission: Permission.MODERATE_MEMBERS,
    options: [target, { name: "duration", type: "duration", description: "How long, up to 28d (10m, 1h, 1d)", required: true }, reason()],
    async run(ctx, v) {
      const guildId = mustOutrank(ctx, v.user!);
      const seconds = Number(v.duration);
      if (seconds < 1 || seconds > 28 * 86_400) throw new Error("timeouts last 1 second to 28 days");
      await updateMember(guildId, v.user!.id, { timeoutUntil: Date.now() + seconds * 1000 }, String(v.reason ?? ""));
      return { notice: `${v.user!.username} is timed out for ${asSeconds(seconds)}` };
    },
  },
  {
    name: "untimeout",
    description: "Lifts a member's timeout",
    guildOnly: true,
    permission: Permission.MODERATE_MEMBERS,
    options: [target, reason()],
    async run(ctx, v) {
      const guildId = mustOutrank(ctx, v.user!);
      await updateMember(guildId, v.user!.id, { timeoutUntil: 0 }, String(v.reason ?? ""));
      return { notice: `${v.user!.username}'s timeout is lifted` };
    },
  },
  {
    name: "kick",
    description: "Removes a member (they can rejoin with an invite)",
    guildOnly: true,
    permission: Permission.KICK_MEMBERS,
    options: [target, reason()],
    async run(ctx, v) {
      const guildId = mustOutrank(ctx, v.user!);
      await kickMember(guildId, v.user!.id, String(v.reason ?? ""));
      return { notice: `${v.user!.username} was kicked` };
    },
  },
  {
    name: "ban",
    description: "Bans a member and deletes their last day of messages",
    guildOnly: true,
    permission: Permission.BAN_MEMBERS,
    options: [target, reason()],
    async run(ctx, v) {
      const guildId = mustOutrank(ctx, v.user!);
      await banMember(guildId, v.user!.id, String(v.reason ?? ""), 86_400);
      return { notice: `${v.user!.username} was banned` };
    },
  },
  {
    name: "unban",
    description: "Lets a banned user back in",
    guildOnly: true,
    permission: Permission.BAN_MEMBERS,
    options: [{ name: "username", type: "text", description: "Their username", required: true }, reason()],
    async run(ctx, v) {
      const guildId = guildOf(ctx);
      const name = String(v.username).replace(/^@/, "").toLowerCase();
      const ban = (await fetchBans(guildId)).find((b) => b.user.username === name);
      if (!ban) throw new Error(`${name} isn't banned here`);
      await unbanMember(guildId, ban.userId, String(v.reason ?? ""));
      return { notice: `${name} is unbanned` };
    },
  },
  {
    name: "purge",
    description: "Deletes the newest messages here (1–100)",
    guildOnly: true,
    permission: Permission.MANAGE_MESSAGES,
    options: [
      { name: "count", type: "integer", description: "How many, 1–100", required: true, min: 1, max: 100 },
      { name: "user", type: "user", description: "Only theirs (optional)" },
    ],
    async run(ctx, v) {
      const deleted = await purgeMessages(ctx.channel.id, Number(v.count), v.user?.id);
      return { notice: `deleted ${deleted} message${deleted === 1 ? "" : "s"}` };
    },
  },
  {
    name: "slowmode",
    description: "Sets how often each member may post here (off to stop)",
    guildOnly: true,
    permission: Permission.MANAGE_CHANNELS,
    options: [{ name: "every", type: "duration", description: "off, 5s, 30s, 1m, 10m, 1h, 6h", required: true }],
    async run(ctx, v) {
      const wanted = Number(v.every);
      // The nearest allowed step at or above what was asked for (6h at most).
      const steps = LIMITS.rateLimits as readonly number[];
      const value = wanted === 0 ? 0 : (steps.find((step) => step >= wanted) ?? steps[steps.length - 1]!);
      await updateChannel(ctx.channel.id, { rateLimit: value });
      return { notice: value ? `slowmode: one message every ${asSeconds(value)}` : "slowmode is off" };
    },
  },
  {
    name: "lock",
    description: "Stops @everyone sending messages in this channel",
    guildOnly: true,
    permission: Permission.MANAGE_ROLES,
    options: [],
    async run(ctx) {
      const channel = lockTarget(ctx);
      const everyone = rolesOf(ctx.state, channel.guildId!).find((r) => r.everyone)!;
      const current = channel.overwrites.find((o) => o.type === "role" && o.id === everyone.id) ?? { id: everyone.id, type: "role" as const, allow: 0, deny: 0 };
      await setOverwrite(channel.id, { ...current, allow: current.allow & ~SEND, deny: current.deny | SEND });
      return { notice: `#${channel.name} is locked` };
    },
  },
  {
    name: "unlock",
    description: "Lets @everyone send messages here again",
    guildOnly: true,
    permission: Permission.MANAGE_ROLES,
    options: [],
    async run(ctx) {
      const channel = lockTarget(ctx);
      const everyone = rolesOf(ctx.state, channel.guildId!).find((r) => r.everyone)!;
      const current = channel.overwrites.find((o) => o.type === "role" && o.id === everyone.id);
      if (!current || !(current.deny & SEND)) return { notice: `#${channel.name} isn't locked` };
      const next = { ...current, deny: current.deny & ~SEND };
      if (!next.allow && !next.deny) await deleteOverwrite(channel.id, everyone.id, "role");
      else await setOverwrite(channel.id, next);
      return { notice: `#${channel.name} is unlocked` };
    },
  },
  {
    name: "role",
    description: "Gives or takes a role",
    guildOnly: true,
    permission: Permission.MANAGE_ROLES,
    options: [
      { name: "action", type: "choice", description: "add or remove", required: true, choices: ["add", "remove"] },
      target,
      { name: "role", type: "role", description: "Which role", required: true },
    ],
    async run(ctx, v) {
      const guildId = guildOf(ctx);
      const user = v.user!;
      const role = v.role!;
      const member = ctx.state.members[guildId]?.[user.id];
      if (!member) throw new Error(`${user.username} isn't in this server`);
      const adding = v.action === "add";
      if (member.roles.includes(role.id) === adding) return { notice: `${user.username} ${adding ? "already has" : "doesn't have"} ${role.name}` };
      await updateMember(guildId, user.id, { roles: adding ? [...member.roles, role.id] : member.roles.filter((r) => r !== role.id) });
      return { notice: `${adding ? "gave" : "took"} ${role.name} ${adding ? "to" : "from"} ${user.username}` };
    },
  },
];
