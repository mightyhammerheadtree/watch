// The chat's wire contract, shared by the server (server/chat/) and the app
// (src/pages/chat/): every entity as it travels as JSON, the gateway events,
// the limits both sides enforce, and the permission math. Pure TypeScript with
// no imports, so Bun runs it on the server and Vite bundles it for the page.
//
// All ids are positive integers (SQLite rowids). Ids are only unique within
// their kind: a guild and a channel can share a number. Times are epoch ms.

// ---- limits ----

export const LIMITS = {
  messageLength: 2000,
  /** Files per message, and bytes per file. */
  attachments: 10,
  attachmentBytes: 10 * 1024 * 1024,
  guildName: 100,
  channelName: 100,
  channelTopic: 1024,
  roleName: 100,
  nickname: 32,
  customStatus: 128,
  /** Recipients of a group DM besides its owner. */
  groupDmRecipients: 9,
  guildsPerUser: 100,
  channelsPerGuild: 500,
  rolesPerGuild: 250,
  emojisPerGuild: 100,
  emojiName: 32,
  emojiBytes: 256 * 1024,
  guildIconBytes: 512 * 1024,
  reactionsPerMessage: 20,
  /** Messages per request when paging history; the default is 50. */
  messagePage: 100,
  memberPage: 1000,
  searchPage: 25,
  /** Slowmode choices, seconds. */
  rateLimits: [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600],
  /** Typing lasts this long unless renewed. */
  typingMs: 10_000,
  /** Messages a user may send per channel per window (on top of slowmode)... */
  sendBurst: 5,
  /** ...and across all channels per window. */
  userSendBurst: 10,
  sendWindowMs: 5_000,
  /** Upload bytes a user may send per rolling window (multipart bodies, counted as declared). */
  uploadBudgetBytes: 250 * 1024 * 1024,
  uploadBudgetWindowMs: 60 * 60_000,
  /** Calls run through a LiveKit SFU, so each client uploads once whatever the size. */
  voicePerChannel: 50,
} as const;

// ---- users ----

export type ChatUser = {
  id: number;
  username: string;
  displayName: string;
  bio: string;
  /** Root-relative api paths (the account's pictures), or null. */
  avatar: string | null;
  banner: string | null;
  createdAt: number;
};

/** What a user chose. "invisible" shows as offline to everyone else. */
export type StatusChoice = "online" | "idle" | "dnd" | "invisible";
/** What others see. */
export type Status = "online" | "idle" | "dnd" | "offline";

export type Presence = { userId: number; status: Status; customStatus: string };

export const RelationshipType = {
  FRIEND: 1,
  BLOCKED: 2,
  INCOMING: 3,
  OUTGOING: 4,
} as const;
export type RelationshipType = (typeof RelationshipType)[keyof typeof RelationshipType];

/** One per other user; `user` is the other side. */
export type Relationship = { userId: number; type: RelationshipType; user: ChatUser; since: number };

// ---- guilds ----

export type Guild = {
  id: number;
  name: string;
  description: string;
  /** Root-relative icon path, or null. */
  icon: string | null;
  ownerId: number;
  /** Where join messages are posted, or null for none. */
  systemChannelId: number | null;
  createdAt: number;
  memberCount: number;
};

export type Role = {
  id: number;
  guildId: number;
  name: string;
  /** 0xRRGGBB, 0 for no colour. */
  color: number;
  /** Shown as its own group in the member list. */
  hoist: boolean;
  mentionable: boolean;
  /** Bit field of Permission. */
  permissions: number;
  /** Higher outranks lower. @everyone is 0 and always last. */
  position: number;
  /** The guild's @everyone role, which every member has implicitly. */
  everyone: boolean;
};

export type Member = {
  guildId: number;
  userId: number;
  nick: string;
  /** Role ids, @everyone not included. */
  roles: number[];
  joinedAt: number;
  /** Timed out until then (ms), or 0. */
  timeoutUntil: number;
  /** Server-muted / server-deafened in voice by a moderator. */
  mute: boolean;
  deaf: boolean;
};

export type Ban = { userId: number; user: ChatUser; reason: string; createdAt: number };

export type Emoji = { id: number; guildId: number; name: string; animated: boolean; url: string; creatorId: number };

export type Invite = {
  code: string;
  guildId: number;
  channelId: number;
  inviterId: number;
  uses: number;
  /** 0 for unlimited. */
  maxUses: number;
  /** 0 for never. */
  expiresAt: number;
  createdAt: number;
};

/** GET invites/:code, for the join screen. */
export type InvitePreview = {
  code: string;
  guild: Pick<Guild, "id" | "name" | "icon" | "description">;
  channelName: string;
  inviter: ChatUser | null;
  memberCount: number;
  onlineCount: number;
};

// ---- channels ----

export const ChannelType = {
  TEXT: 0,
  DM: 1,
  VOICE: 2,
  GROUP_DM: 3,
  CATEGORY: 4,
  ANNOUNCEMENT: 5,
  THREAD: 11,
} as const;
export type ChannelType = (typeof ChannelType)[keyof typeof ChannelType];

export type Overwrite = { id: number; type: "role" | "member"; allow: number; deny: number };

export type Channel = {
  id: number;
  type: ChannelType;
  /** null for DMs and group DMs. */
  guildId: number | null;
  /** Empty for a DM (shown as the other user); optional for a group DM. */
  name: string;
  topic: string;
  /** The category of a guild channel, or the channel a thread belongs to. */
  parentId: number | null;
  /** Order among siblings (same parentId), ascending. */
  position: number;
  /** Slowmode in seconds, 0 for off. */
  rateLimit: number;
  overwrites: Overwrite[];
  /** DMs and group DMs: everyone in it, you included (one object serves every recipient). */
  recipientIds: number[];
  /** Group DM owner, or the user who started a thread. */
  ownerId: number | null;
  /** Group DM icon path, or null. */
  icon: string | null;
  /** Newest message id, 0 if none; drives unread state and DM ordering. */
  lastMessageId: number;
  lastPinAt: number;
  /** Threads: the message it was started from (0 for none), archived, and how many messages. */
  threadMessageId: number;
  archived: boolean;
  messageCount: number;
  createdAt: number;
};

export const isGuildText = (channel: Channel) =>
  channel.type === ChannelType.TEXT || channel.type === ChannelType.ANNOUNCEMENT || channel.type === ChannelType.THREAD;
export const isPrivate = (channel: Channel) => channel.type === ChannelType.DM || channel.type === ChannelType.GROUP_DM;
/** Channels that hold messages. */
export const isTextBased = (channel: Channel) => isGuildText(channel) || isPrivate(channel);
/** Channels you can join a call in: voice channels, DMs and group DMs. */
export const isVoiceCapable = (channel: Channel) => channel.type === ChannelType.VOICE || isPrivate(channel);

// ---- messages ----

export const MessageType = {
  DEFAULT: 0,
  RECIPIENT_ADD: 1,
  RECIPIENT_REMOVE: 2,
  CALL: 3,
  CHANNEL_NAME_CHANGE: 4,
  PIN: 6,
  MEMBER_JOIN: 7,
  THREAD_CREATED: 18,
  REPLY: 19,
  /** AutoMod stopped a message; posted in the alert channel. Content is the reason. */
  AUTOMOD_ACTION: 24,
  /** Interactive poll message. */
  POLL: 26,
  /** breeze-only: a /remind came due; posted as its owner, mentioning them. Content is the reminder. */
  REMINDER: 100,
} as const;
export type MessageType = (typeof MessageType)[keyof typeof MessageType];

export type Poll = {
  question: string;
  answers: { id: number; text: string; emoji: string | null; votes: number; me: boolean }[];
  allowMulti: boolean;
  expiresAt: number;
  endedAt: number;
  totalVotes: number;
};

export type Attachment = {
  id: number;
  filename: string;
  size: number;
  contentType: string;
  /** Images and videos the client measured before upload, else 0. */
  width: number;
  height: number;
  /** Root-relative download path. */
  url: string;
  spoiler: boolean;
};

/**
 * Reactions are summarised per emoji; `me` says whether you are among them.
 * Only REST replies fill `me` for you; a broadcast MESSAGE_UPDATE carries
 * `me: false`, so clients keep the reactions they already hold on update.
 */
export type Reaction = { emoji: string; count: number; me: boolean };

/** The message a reply points at, trimmed; null when it was deleted. */
export type ReplyRef = { id: number; authorId: number; content: string; attachments: number } | null;

export type Message = {
  id: number;
  channelId: number;
  /** For system messages, the user the event is about. */
  authorId: number;
  type: MessageType;
  /** Markdown with tokens: <@userId>, <@&roleId>, <#channelId>, <:name:emojiId>, <a:name:emojiId>, @everyone, @here, <t:unixSeconds:style>. */
  content: string;
  createdAt: number;
  editedAt: number;
  pinned: boolean;
  mentionEveryone: boolean;
  /** Users mentioned directly, and roles. */
  mentions: number[];
  mentionRoles: number[];
  attachments: Attachment[];
  reactions: Reaction[];
  /** Set on replies (type REPLY). */
  replyTo: number;
  reply?: ReplyRef;
  /** A thread started from this message, if any. */
  threadId: number;
  /** Present for POLL messages. */
  poll?: Poll;
  /** Echoed from the send request so the sender can swap its pending copy. */
  nonce?: string;
};

export type ReadState = { channelId: number; lastReadId: number; mentionCount: number };

// ---- moderation ----

/** What the audit log records. */
export const AUDIT_ACTIONS = [
  "guild_update",
  "channel_create",
  "channel_update",
  "channel_delete",
  "overwrite_update",
  "overwrite_delete",
  "role_create",
  "role_update",
  "role_delete",
  "member_kick",
  "member_ban",
  "member_unban",
  "member_timeout",
  "member_nick",
  "member_roles",
  "member_voice",
  "message_delete",
  "message_purge",
  "message_pin",
  "invite_create",
  "invite_delete",
  "emoji_create",
  "emoji_update",
  "emoji_delete",
  "automod_update",
  "automod_block",
  "automod_timeout",
  "warning_add",
  "warning_remove",
  "report_resolve",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  id: number;
  guildId: number;
  /** Who did it; 0 for AutoMod. */
  actorId: number;
  action: AuditAction;
  /** What it was done to: a user, channel, role, message, invite code or emoji. */
  targetType: "user" | "channel" | "role" | "message" | "invite" | "emoji" | "guild" | "report" | "warning";
  targetId: string;
  reason: string;
  /** Short before → after notes, e.g. { name: ["old", "new"] }, or details (count, duration). */
  changes: Record<string, unknown>;
  createdAt: number;
};

/** A guild's AutoMod rules. Members with Manage Messages (and owners, administrators) are never filtered. */
export type AutoModConfig = {
  enabled: boolean;
  /** Words or phrases; `*` matches any letters (e.g. "bad*"). Case-insensitive, whole words. */
  blockedWords: string[];
  blockLinks: boolean;
  /** Domains links may still point to when blockLinks is on (subdomains included). */
  allowedDomains: string[];
  blockInvites: boolean;
  /** Most distinct user and role mentions per message; 0 for no limit. */
  mentionLimit: number;
  /** More than `messages` within `seconds` is spam; 0 messages for off. */
  spam: { messages: number; seconds: number };
  /** Timeout for breaking a rule, seconds; 0 just blocks the message. */
  timeoutSeconds: number;
  /** Where AutoMod reports what it did, or null. */
  alertChannelId: number | null;
  exemptRoleIds: number[];
  exemptChannelIds: number[];
  /** After this many warnings, time the member out; 0 for never. */
  warnThreshold: number;
  warnTimeoutSeconds: number;
};

export const DEFAULT_AUTOMOD: AutoModConfig = {
  enabled: false,
  blockedWords: [],
  blockLinks: false,
  allowedDomains: [],
  blockInvites: false,
  mentionLimit: 0,
  spam: { messages: 0, seconds: 5 },
  timeoutSeconds: 0,
  alertChannelId: null,
  exemptRoleIds: [],
  exemptChannelIds: [],
  warnThreshold: 0,
  warnTimeoutSeconds: 3600,
};

/** guildId null: a chat-wide warning from breeze staff (moderatorId is 0 when the warned user sees it). */
export type Warning = { id: number; guildId: number | null; userId: number; moderatorId: number; reason: string; createdAt: number };

export type Report = {
  id: number;
  guildId: number;
  channelId: number;
  messageId: number;
  reporterId: number;
  reason: string;
  status: "open" | "resolved" | "dismissed";
  resolvedBy: number;
  resolution: string;
  createdAt: number;
  /** The message as it was when reported (it may have been deleted since). */
  snapshot: { authorId: number; content: string; attachments: number; createdAt: number };
};

/** A guild or a channel you silenced: no unread badge, no mention badge except direct mentions. */
export type Mute = { kind: "guild" | "channel"; id: number };

// ---- voice ----

export type VoiceState = {
  userId: number;
  channelId: number;
  guildId: number | null;
  selfMute: boolean;
  selfDeaf: boolean;
  /** Camera on. */
  selfVideo: boolean;
  /** Sharing the screen. */
  selfStream: boolean;
  /** Server mute/deafen from a moderator (guild voice only). */
  mute: boolean;
  deaf: boolean;
};

/**
 * POST voice/token { channelId }: a LiveKit access token for that call's room,
 * issued only when you may connect (and publish only what you may: SPEAK, STREAM).
 * The client joins the room with livekit-client, then reports its state with the
 * voice_state gateway op so everyone's sidebar shows who is in the call. An empty
 * `url` means LiveKit is served on the chat API's own origin (LIVEKIT_URL=same-origin).
 */
export type VoiceToken = { url: string; token: string; room: string };

// ---- gateway ----
//
// WebSocket at /api/chat/gateway. The client's first frame is identify; the
// server answers READY or closes with 4001 (bad token). After that the server
// only sends dispatches; Bun's own ping keeps the socket alive. On close the
// client reconnects with backoff and identifies again (a fresh READY).

export type ClientFrame =
  /** `device`: this browser's random ID (see staff network bans). */
  | { op: "identify"; token: string; device?: string }
  /**
   * `status`/`customStatus` change your chosen status (saved, every device).
   * `afk` only says this socket has had no input for a while: you show idle
   * while every socket of yours is afk and your choice is online.
   */
  | { op: "presence"; status?: StatusChoice; customStatus?: string; afk?: boolean }
  /** Join (or move to) a call; channelId null leaves. */
  | { op: "voice_state"; channelId: number | null; selfMute: boolean; selfDeaf: boolean; selfVideo: boolean; selfStream: boolean };

/**
 * SUSPENDED: the account (or this device or network) is barred from chat; the close reason says why.
 * RATE_LIMITED: too many frames (or connections) too fast; reconnecting with backoff is fine.
 */
export const CloseCode = { BAD_TOKEN: 4001, REPLACED: 4002, BAD_FRAME: 4003, SUSPENDED: 4004, RATE_LIMITED: 4005 } as const;

export type Ready = {
  user: ChatUser;
  /** Your own choice, which `presences` shows as offline when invisible. */
  status: StatusChoice;
  customStatus: string;
  guilds: {
    guild: Guild;
    channels: Channel[];
    roles: Role[];
    emojis: Emoji[];
    /** Your own membership. Others come from GET guilds/:id/members. */
    me: Member;
    voiceStates: VoiceState[];
  }[];
  /** DMs and group DMs you are in, newest first. (A guild's unarchived threads are in its `channels`.) */
  privateChannels: Channel[];
  /** Every user referenced above (recipients, relationships, voice). */
  users: ChatUser[];
  relationships: Relationship[];
  /** Friends and everyone sharing a guild with you who is not offline. */
  presences: Presence[];
  readStates: ReadState[];
  mutes: Mute[];
  /** Calls in your DMs and group DMs. */
  privateVoiceStates: VoiceState[];
  /** A chat-wide mute from breeze staff, or null: you can read but not post, react, talk or start conversations. */
  chatMute: ChatMute | null;
  /** Which chat-wide features are on (staff switch them; see CHAT_FEATURE_INFO). */
  features: ChatFeatures;
};

export type Dispatch =
  | { t: "READY"; d: Ready }
  | { t: "USER_UPDATE"; d: ChatUser }
  | { t: "GUILD_CREATE"; d: Ready["guilds"][number] }
  | { t: "GUILD_UPDATE"; d: Guild }
  /** You left, were kicked or banned, or it was deleted. */
  | { t: "GUILD_DELETE"; d: { id: number } }
  | { t: "CHANNEL_CREATE"; d: Channel }
  | { t: "CHANNEL_UPDATE"; d: Channel }
  | { t: "CHANNEL_DELETE"; d: { id: number; guildId: number | null } }
  | { t: "ROLE_CREATE"; d: Role }
  | { t: "ROLE_UPDATE"; d: Role }
  | { t: "ROLE_DELETE"; d: { id: number; guildId: number } }
  | { t: "MEMBER_ADD"; d: Member & { user: ChatUser } }
  | { t: "MEMBER_UPDATE"; d: Member }
  | { t: "MEMBER_REMOVE"; d: { guildId: number; userId: number } }
  | { t: "BAN_ADD"; d: { guildId: number; userId: number } }
  | { t: "BAN_REMOVE"; d: { guildId: number; userId: number } }
  | { t: "EMOJIS_UPDATE"; d: { guildId: number; emojis: Emoji[] } }
  | { t: "MESSAGE_CREATE"; d: Message & { guildId: number | null; author: ChatUser } }
  | { t: "MESSAGE_UPDATE"; d: Message }
  | { t: "MESSAGE_DELETE"; d: { id: number; channelId: number } }
  | { t: "REACTION_ADD"; d: { messageId: number; channelId: number; userId: number; emoji: string } }
  | { t: "REACTION_REMOVE"; d: { messageId: number; channelId: number; userId: number; emoji: string } }
  /** A moderator cleared all of one emoji, or all reactions (emoji null). */
  | { t: "REACTION_CLEAR"; d: { messageId: number; channelId: number; emoji: string | null } }
  | { t: "TYPING_START"; d: { channelId: number; userId: number; at: number } }
  | { t: "PRESENCE_UPDATE"; d: Presence }
  | { t: "RELATIONSHIP_ADD"; d: Relationship }
  | { t: "RELATIONSHIP_REMOVE"; d: { userId: number } }
  /** Your own read position moved (on another device, or by sending). */
  | { t: "READ_STATE_UPDATE"; d: ReadState }
  | { t: "MUTES_UPDATE"; d: Mute[] }
  /** Your own status, set on another device. */
  | { t: "STATUS_UPDATE"; d: { status: StatusChoice; customStatus: string } }
  /** channelId 0 means the user left the call. */
  | { t: "VOICE_STATE_UPDATE"; d: VoiceState }
  /** You were warned in a server, or by breeze staff (guildId null). */
  | { t: "WARNING_ADD"; d: Warning }
  /** breeze staff muted you chat-wide, changed it, or lifted it (null). */
  | { t: "CHAT_MUTE_UPDATE"; d: { mute: ChatMute | null } }
  /** Sent to moderators when the open report count of a server changes. */
  | { t: "REPORTS_UPDATE"; d: { guildId: number; open: number } }
  /** Sent to staff who handle reports when the open count of staff reports changes. */
  | { t: "STAFF_REPORTS_UPDATE"; d: { open: number } }
  /** Staff turned chat-wide features on or off (sent to everyone). */
  | { t: "FEATURES_UPDATE"; d: ChatFeatures };

export type DispatchType = Dispatch["t"];

// ---- permissions ----
//
// Discord's model with our own bit numbers (all below 2^31, so plain JS
// bitwise operators work): @everyone, then roles, then channel overwrites in
// the order @everyone, roles, member. Owners and administrators have all.

export const Permission = {
  CREATE_INVITE: 1 << 0,
  KICK_MEMBERS: 1 << 1,
  BAN_MEMBERS: 1 << 2,
  ADMINISTRATOR: 1 << 3,
  MANAGE_CHANNELS: 1 << 4,
  MANAGE_GUILD: 1 << 5,
  ADD_REACTIONS: 1 << 6,
  VIEW_AUDIT_LOG: 1 << 7,
  VIEW_CHANNEL: 1 << 8,
  SEND_MESSAGES: 1 << 9,
  MANAGE_MESSAGES: 1 << 10,
  EMBED_LINKS: 1 << 11,
  ATTACH_FILES: 1 << 12,
  READ_MESSAGE_HISTORY: 1 << 13,
  MENTION_EVERYONE: 1 << 14,
  USE_EXTERNAL_EMOJIS: 1 << 15,
  CONNECT: 1 << 16,
  SPEAK: 1 << 17,
  MUTE_MEMBERS: 1 << 18,
  DEAFEN_MEMBERS: 1 << 19,
  MOVE_MEMBERS: 1 << 20,
  STREAM: 1 << 21,
  CHANGE_NICKNAME: 1 << 22,
  MANAGE_NICKNAMES: 1 << 23,
  MANAGE_ROLES: 1 << 24,
  MANAGE_EMOJIS: 1 << 25,
  CREATE_THREADS: 1 << 26,
  MANAGE_THREADS: 1 << 27,
  SEND_MESSAGES_IN_THREADS: 1 << 28,
  MODERATE_MEMBERS: 1 << 29,
} as const;
export type PermissionName = keyof typeof Permission;

export const ALL_PERMISSIONS = Object.values(Permission).reduce((all, bit) => all | bit, 0);

/** What a new guild's @everyone can do. */
export const DEFAULT_EVERYONE =
  Permission.CREATE_INVITE |
  Permission.ADD_REACTIONS |
  Permission.VIEW_CHANNEL |
  Permission.SEND_MESSAGES |
  Permission.EMBED_LINKS |
  Permission.ATTACH_FILES |
  Permission.READ_MESSAGE_HISTORY |
  Permission.USE_EXTERNAL_EMOJIS |
  Permission.CONNECT |
  Permission.SPEAK |
  Permission.STREAM |
  Permission.CHANGE_NICKNAME |
  Permission.CREATE_THREADS |
  Permission.SEND_MESSAGES_IN_THREADS;

/** What a timed-out member keeps. */
const TIMEOUT_ALLOWED = Permission.VIEW_CHANNEL | Permission.READ_MESSAGE_HISTORY;

/** Labels and one-line help for the role and overwrite editors. */
export const PERMISSION_INFO: { name: PermissionName; label: string; description: string; channel: boolean }[] = [
  { name: "ADMINISTRATOR", label: "Administrator", description: "Every permission, and bypasses channel overrides. Dangerous.", channel: false },
  { name: "VIEW_CHANNEL", label: "View Channels", description: "See channels and read new messages.", channel: true },
  { name: "MANAGE_CHANNELS", label: "Manage Channels", description: "Create, edit and delete channels.", channel: true },
  { name: "MANAGE_ROLES", label: "Manage Roles", description: "Create and edit roles below their highest role, and channel permissions.", channel: true },
  { name: "MANAGE_EMOJIS", label: "Manage Emoji", description: "Add and remove custom emoji.", channel: false },
  { name: "VIEW_AUDIT_LOG", label: "View Audit Log", description: "See the log of moderation and settings changes.", channel: false },
  { name: "MANAGE_GUILD", label: "Manage Server", description: "Change the server's name, icon and settings, and manage invites.", channel: false },
  { name: "CREATE_INVITE", label: "Create Invite", description: "Invite new people.", channel: true },
  { name: "CHANGE_NICKNAME", label: "Change Nickname", description: "Change their own nickname.", channel: false },
  { name: "MANAGE_NICKNAMES", label: "Manage Nicknames", description: "Change other members' nicknames.", channel: false },
  { name: "KICK_MEMBERS", label: "Kick Members", description: "Remove members, who can rejoin with an invite.", channel: false },
  { name: "BAN_MEMBERS", label: "Ban Members", description: "Remove members for good.", channel: false },
  { name: "MODERATE_MEMBERS", label: "Timeout Members", description: "Stop members from talking for a while.", channel: false },
  { name: "SEND_MESSAGES", label: "Send Messages", description: "Post in text channels.", channel: true },
  { name: "SEND_MESSAGES_IN_THREADS", label: "Send Messages in Threads", description: "Post in threads.", channel: true },
  { name: "CREATE_THREADS", label: "Create Threads", description: "Start threads.", channel: true },
  { name: "MANAGE_THREADS", label: "Manage Threads", description: "Rename, archive and delete threads.", channel: true },
  { name: "EMBED_LINKS", label: "Embed Links", description: "Links show a preview.", channel: true },
  { name: "ATTACH_FILES", label: "Attach Files", description: "Upload files and images.", channel: true },
  { name: "ADD_REACTIONS", label: "Add Reactions", description: "Add new reactions to messages.", channel: true },
  { name: "USE_EXTERNAL_EMOJIS", label: "Use External Emoji", description: "Use custom emoji from other servers.", channel: true },
  { name: "MENTION_EVERYONE", label: "Mention @everyone and All Roles", description: "Ping everyone, or any role.", channel: true },
  { name: "MANAGE_MESSAGES", label: "Manage Messages", description: "Delete and pin others' messages, remove reactions.", channel: true },
  { name: "READ_MESSAGE_HISTORY", label: "Read Message History", description: "Read messages sent before they arrived.", channel: true },
  { name: "CONNECT", label: "Connect", description: "Join voice channels.", channel: true },
  { name: "SPEAK", label: "Speak", description: "Talk in voice channels.", channel: true },
  { name: "STREAM", label: "Video", description: "Turn on the camera and share the screen.", channel: true },
  { name: "MUTE_MEMBERS", label: "Mute Members", description: "Mute others in voice.", channel: true },
  { name: "DEAFEN_MEMBERS", label: "Deafen Members", description: "Deafen others in voice.", channel: true },
  { name: "MOVE_MEMBERS", label: "Move Members", description: "Move or disconnect others in voice.", channel: true },
];

export const has = (permissions: number, bit: number) => (permissions & bit) === bit;

/** Guild-wide permissions of a member (no channel overwrites). */
export function guildPermissions(guild: Pick<Guild, "ownerId">, roles: Role[], member: Pick<Member, "userId" | "roles" | "timeoutUntil">, now = Date.now()): number {
  if (guild.ownerId === member.userId) return ALL_PERMISSIONS;
  let permissions = 0;
  for (const role of roles) {
    if (role.everyone || member.roles.includes(role.id)) permissions |= role.permissions;
  }
  if (has(permissions, Permission.ADMINISTRATOR)) return ALL_PERMISSIONS;
  if (member.timeoutUntil > now) permissions &= TIMEOUT_ALLOWED;
  return permissions;
}

/**
 * A member's permissions in a channel. `parent` is needed for threads, which
 * take their channel's permissions. Owners and administrators skip overwrites;
 * without VIEW_CHANNEL a channel grants nothing.
 */
export function channelPermissions(
  guild: Pick<Guild, "ownerId">,
  roles: Role[],
  member: Pick<Member, "userId" | "roles" | "timeoutUntil">,
  channel: Pick<Channel, "type" | "overwrites">,
  parent?: Pick<Channel, "type" | "overwrites"> | null,
  now = Date.now(),
): number {
  const base = guildPermissions(guild, roles, member, now);
  if (base === ALL_PERMISSIONS) return ALL_PERMISSIONS;
  const source = channel.type === ChannelType.THREAD && parent ? parent : channel;
  let permissions = base;
  const everyone = roles.find((role) => role.everyone);
  const everyoneOverwrite = everyone && source.overwrites.find((o) => o.type === "role" && o.id === everyone.id);
  if (everyoneOverwrite) permissions = (permissions & ~everyoneOverwrite.deny) | everyoneOverwrite.allow;
  let allow = 0;
  let deny = 0;
  for (const overwrite of source.overwrites) {
    if (overwrite.type === "role" && member.roles.includes(overwrite.id)) {
      allow |= overwrite.allow;
      deny |= overwrite.deny;
    }
  }
  permissions = (permissions & ~deny) | allow;
  const own = source.overwrites.find((o) => o.type === "member" && o.id === member.userId);
  if (own) permissions = (permissions & ~own.deny) | own.allow;
  if (member.timeoutUntil > now) permissions &= TIMEOUT_ALLOWED;
  if (!has(permissions, Permission.VIEW_CHANNEL)) return 0;
  return permissions;
}

/** The highest position among a member's roles (0 for @everyone only); owners outrank all. */
export function topRolePosition(guild: Pick<Guild, "ownerId">, roles: Role[], member: Pick<Member, "userId" | "roles">): number {
  if (guild.ownerId === member.userId) return Number.MAX_SAFE_INTEGER;
  let top = 0;
  for (const role of roles) if (member.roles.includes(role.id) && role.position > top) top = role.position;
  return top;
}

/** The colour a member's name shows in: their highest coloured role, or 0. */
export function memberColor(roles: Role[], member: Pick<Member, "roles">): number {
  let best: Role | null = null;
  for (const role of roles) {
    if (role.color && member.roles.includes(role.id) && (!best || role.position > best.position)) best = role;
  }
  return best?.color ?? 0;
}

// ---- tokens in message content ----

export const MENTION_USER = /<@!?(\d+)>/g;
export const MENTION_ROLE = /<@&(\d+)>/g;
export const MENTION_CHANNEL = /<#(\d+)>/g;
export const CUSTOM_EMOJI = /<(a?):(\w{2,32}):(\d+)>/g;
export const TIMESTAMP = /<t:(-?\d{1,13})(?::([tTdDfFR]))?>/g;

/** Reaction emoji travel as the unicode text, or "name:id" for a custom emoji (also in the url, encoded). */
export const customReaction = (emoji: Pick<Emoji, "name" | "id">) => `${emoji.name}:${emoji.id}`;
export const parseCustomReaction = (emoji: string): { name: string; id: number } | null => {
  const match = /^(\w{2,32}):(\d+)$/.exec(emoji);
  return match ? { name: match[1]!, id: Number(match[2]) } : null;
};

// ---- breeze staff (site-wide moderation) ----

/** What a staff member may do across all of chat. Owners (BREEZE_OWNERS) have everything. */
export const StaffPermission = {
  /** See and handle reports from DMs and ones servers pass up; delete reported messages. */
  REPORTS: 1 << 0,
  /** Suspend and restore accounts. */
  SUSPEND: 1 << 1,
  /** Ban devices and networks (with suspensions, or on their own). */
  NETWORK_BANS: 1 << 2,
  /** Look up any server and delete it. */
  SERVERS: 1 << 3,
  /** Read the staff audit log. */
  AUDIT: 1 << 4,
  /** Grant and take staff permissions (only ones they have themselves). */
  STAFF: 1 << 5,
  /** Warn accounts chat-wide, and remove those warnings. */
  WARN: 1 << 6,
  /** Mute accounts chat-wide: they can read but not post, react, talk or start conversations. */
  MUTE: 1 << 7,
  /** Read any account's messages across chat, delete them, and purge them by time. */
  MESSAGES: 1 << 8,
  /** Turn chat-wide features (images, voice, polls…) on and off for everyone. */
  FEATURES: 1 << 9,
} as const;
export const ALL_STAFF_PERMISSIONS = Object.values(StaffPermission).reduce((a, b) => a | b, 0);

export const STAFF_PERMISSION_INFO: { name: keyof typeof StaffPermission; label: string; description: string }[] = [
  { name: "REPORTS", label: "Reports", description: "See reported DMs and reports servers send up; delete the reported messages." },
  { name: "SUSPEND", label: "Suspend accounts", description: "Bar an account from chat, for a while or for good." },
  { name: "NETWORK_BANS", label: "Device and network bans", description: "Bar the devices and networks someone used, so new accounts can't get around a ban." },
  { name: "SERVERS", label: "Servers", description: "Look up any server and delete it." },
  { name: "AUDIT", label: "Audit log", description: "See what staff have done." },
  { name: "STAFF", label: "Manage staff", description: "Give and take these permissions (only ones they have)." },
  { name: "WARN", label: "Warn accounts", description: "Send someone a chat-wide warning with a reason; it stays on their record." },
  { name: "MUTE", label: "Mute accounts", description: "Stop someone posting, reacting, talking or starting conversations for a while, while they can still read." },
  { name: "MESSAGES", label: "Message management", description: "Read anyone's messages across chat (DMs too), delete them, and purge them in bulk." },
  { name: "FEATURES", label: "Chat features", description: "Turn features like image uploads, voice or polls off (and back on) for everyone, staff included." },
];

// ---- chat-wide feature switches ----

/** Features breeze staff can turn off for all of chat (staff and owners included). All on by default. */
export const CHAT_FEATURES = ["images", "files", "voice", "video", "dms", "servers", "invites", "polls", "reactions", "customEmoji", "icons"] as const;
export type ChatFeature = (typeof CHAT_FEATURES)[number];
export type ChatFeatures = Record<ChatFeature, boolean>;
export const DEFAULT_CHAT_FEATURES: ChatFeatures = Object.fromEntries(CHAT_FEATURES.map((name) => [name, true])) as ChatFeatures;

/** Labels and help for the staff switches; `off` is the reason people see while one is off. */
export const CHAT_FEATURE_INFO: { name: ChatFeature; label: string; description: string; off: string }[] = [
  { name: "images", label: "Images", description: "Attaching images to messages (judged by the file's contents, not its name).", off: "image uploads are turned off right now" },
  { name: "files", label: "Files", description: "Attaching anything that isn't an image: videos, audio, documents, text.", off: "file uploads are turned off right now" },
  { name: "voice", label: "Voice", description: "Joining calls and voice channels. Turning it off ends every call.", off: "voice is turned off right now" },
  { name: "video", label: "Video", description: "Camera and screen sharing in calls. Turning it off stops them in live calls.", off: "video and screen sharing are turned off right now" },
  { name: "dms", label: "New DMs", description: "Starting DMs and group DMs, and adding people to groups. Existing DMs keep working.", off: "starting new DMs is turned off right now" },
  { name: "servers", label: "New servers", description: "Creating servers.", off: "creating servers is turned off right now" },
  { name: "invites", label: "Invites", description: "Creating invites and joining servers with them.", off: "invites are turned off right now" },
  { name: "polls", label: "Polls", description: "Starting polls. Votes on existing polls still count.", off: "polls are turned off right now" },
  { name: "reactions", label: "Reactions", description: "Adding reactions to messages. Removing them still works.", off: "reactions are turned off right now" },
  { name: "customEmoji", label: "Custom emoji", description: "Uploading server emoji. Existing emoji keep working.", off: "emoji uploads are turned off right now" },
  { name: "icons", label: "Icons", description: "Uploading server icons and group DM icons.", off: "icon uploads are turned off right now" },
];

/** Why a feature can't be used while it's off. */
export const featureOff = (name: ChatFeature): string => CHAT_FEATURE_INFO.find((f) => f.name === name)!.off;

export type StaffMe = { permissions: number; owner: boolean };
export type StaffMember = { user: ChatUser; permissions: number; owner: boolean; grantedBy: number; createdAt: number };

export type Suspension = { userId: number; reason: string; until: number; by: number; createdAt: number };

/** A chat-wide mute. until 0 = until lifted; `by` is 0 when the muted user sees it. */
export type ChatMute = { userId: number; reason: string; until: number; by: number; createdAt: number };

/** A banned device or network. Values are salted hashes: nobody sees the IP. guildId null = all of chat. */
export type NetworkBan = {
  id: number;
  kind: "device" | "ip";
  guildId: number | null;
  /** Whose device or network it was, when known. */
  userId: number;
  reason: string;
  expiresAt: number;
  by: number;
  createdAt: number;
};

/** A report staff handle: from a DM or group DM, or passed up by a server's moderators. */
export type StaffReport = Omit<Report, "guildId"> & { guildId: number | null };

export type StaffUserDetail = {
  user: ChatUser;
  suspension: Suspension | null;
  mute: ChatMute | null;
  guilds: { id: number; name: string; owner: boolean }[];
  /** Warnings from servers (a count), and chat-wide ones from staff (newest first). */
  warnings: number;
  staffWarnings: Warning[];
  reportsAgainst: number;
  /** How many distinct devices and networks we've seen them on (last 30 days). */
  devices: number;
  networks: number;
  networkBans: NetworkBan[];
};

/** Where a message staff are looking at lives. DMs and group DMs list who is in them. */
export type StaffChannelRef = { id: number; type: ChannelType; name: string; guildId: number | null; guildName: string; recipientIds: number[] };

/** GET staff/users/:id/messages: their newest messages across chat, a page at a time. */
export type StaffMessagePage = { messages: (Message & { author: ChatUser })[]; channels: StaffChannelRef[]; users: ChatUser[]; hasMore: boolean };

/** How far back POST staff/users/:id/purge reaches. */
export const PURGE_WINDOWS = { hour: 60 * 60_000, day: 24 * 60 * 60_000, week: 7 * 24 * 60 * 60_000, all: 0 } as const;
export type PurgeWindow = keyof typeof PURGE_WINDOWS;

export type StaffGuild = { id: number; name: string; ownerId: number; memberCount: number; createdAt: number };

export type StaffAuditEntry = { id: number; actorId: number; action: string; targetType: string; targetId: string; reason: string; changes: Record<string, unknown>; createdAt: number };
