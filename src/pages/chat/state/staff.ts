// Calls for breeze staff (site-wide moderation) and for the suspended screen.
import {
  StaffPermission,
  type ChatFeatures,
  type ChatMute,
  type ChatUser,
  type Message,
  type NetworkBan,
  type PurgeWindow,
  type StaffAuditEntry,
  type StaffGuild,
  type StaffMe,
  type StaffMessagePage,
  type StaffMember,
  type StaffReport,
  type StaffUserDetail,
  type Suspension,
  type Warning,
} from "../../../lib/chat-protocol";
import { del, get, patch, post, put } from "./api";
import { chatStore, withUsers } from "./store";

const addUsers = (users: ChatUser[]) => chatStore.set((s) => ({ ...s, users: withUsers(s.users, users) }));

/** Loads your staff permissions (and the report count if you handle reports). Quietly 0 on failure. */
export async function loadStaff(): Promise<void> {
  const me = await get<StaffMe>("staff/me").catch(() => ({ permissions: 0, owner: false }));
  chatStore.set((s) => ({ ...s, staffPermissions: me.permissions }));
  if (me.permissions & StaffPermission.REPORTS) {
    const { openCount } = await get<{ openCount: number }>("staff/reports");
    chatStore.set((s) => ({ ...s, staffOpenReports: openCount }));
  }
}

export const fetchSuspension = () => get<{ barred: string | null; suspension: Suspension | null }>("suspension");

export async function fetchStaffReports(closed: boolean): Promise<StaffReport[]> {
  const result = await get<{ reports: StaffReport[]; users: ChatUser[]; openCount: number }>(`staff/reports${closed ? "?status=closed" : ""}`);
  addUsers(result.users);
  chatStore.set((s) => ({ ...s, staffOpenReports: result.openCount }));
  return result.reports;
}

export async function fetchReportContext(reportId: number): Promise<(Message & { author: ChatUser })[]> {
  const messages = await get<(Message & { author: ChatUser })[]>(`staff/reports/${reportId}/context`);
  addUsers(messages.map((m) => m.author));
  return messages;
}

export const resolveStaffReport = (reportId: number, status: StaffReport["status"], resolution = "") => patch(`staff/reports/${reportId}`, { status, resolution });
export const staffDeleteMessage = (channelId: number, messageId: number, reason?: string) => del(`staff/messages/${channelId}/${messageId}`, reason);

export async function searchStaffUsers(query: string): Promise<{ user: ChatUser; suspended: boolean }[]> {
  const list = await get<{ user: ChatUser; suspended: boolean }[]>(`staff/users?q=${encodeURIComponent(query)}`);
  addUsers(list.map((r) => r.user));
  return list;
}

export type StaffUserView = StaffUserDetail & { linked: { user: ChatUser; via: ("device" | "ip")[] }[]; users: ChatUser[] };

export async function fetchStaffUser(userId: number): Promise<StaffUserView> {
  const detail = await get<StaffUserView>(`staff/users/${userId}`);
  addUsers([detail.user, ...detail.linked.map((l) => l.user), ...detail.users]);
  return detail;
}

export const staffWarnUser = (userId: number, reason: string) => post<Warning>(`staff/users/${userId}/warnings`, { reason });
export const staffRemoveWarning = (warningId: number) => del(`staff/warnings/${warningId}`);
/** seconds 0 mutes until lifted. */
export const staffMuteUser = (userId: number, opts: { reason: string; seconds: number }) => put<ChatMute>(`staff/users/${userId}/mute`, opts);
export const staffUnmuteUser = (userId: number) => del(`staff/users/${userId}/mute`);

export async function fetchStaffMessages(userId: number, before?: number): Promise<StaffMessagePage> {
  const page = await get<StaffMessagePage>(`staff/users/${userId}/messages${before ? `?before=${before}` : ""}`);
  addUsers([...page.users, ...page.messages.map((m) => m.author)]);
  return page;
}

/** Deletes an account's messages from the window, a batch per request until none are left; how many went. */
export async function staffPurgeMessages(userId: number, window: PurgeWindow, reason: string): Promise<number> {
  let total = 0;
  for (;;) {
    const { deleted, remaining } = await post<{ deleted: number; remaining: number }>(`staff/users/${userId}/purge`, { window, reason });
    total += deleted;
    if (!remaining || !deleted) return total;
  }
}

/** Your own chat-wide warnings from breeze staff. */
export const fetchMyStaffWarnings = async () => (await get<{ warnings: Warning[] }>("warnings/@me")).warnings;

export const suspendUser = (userId: number, opts: { reason: string; seconds: number; banDevices: boolean; banIps: boolean }) =>
  put<{ suspension: Suspension; networkBans: number }>(`staff/users/${userId}/suspension`, opts);
export const unsuspendUser = (userId: number) => del(`staff/users/${userId}/suspension`);
export const banUserNetworks = (userId: number, opts: { reason: string; devices: boolean; ips: boolean }) => put<{ added: number }>(`staff/users/${userId}/network-bans`, opts);
export const liftUserNetworkBans = (userId: number) => del<{ lifted: number }>(`staff/users/${userId}/network-bans`);

export async function fetchNetworkBans(): Promise<NetworkBan[]> {
  const result = await get<{ bans: NetworkBan[]; users: ChatUser[] }>("staff/network-bans");
  addUsers(result.users);
  return result.bans;
}
export const removeNetworkBan = (id: number) => del(`staff/network-bans/${id}`);

export async function searchStaffGuilds(query: string): Promise<StaffGuild[]> {
  const result = await get<{ guilds: StaffGuild[]; users: ChatUser[] }>(`staff/guilds?q=${encodeURIComponent(query)}`);
  addUsers(result.users);
  return result.guilds;
}
export const staffDeleteGuild = (guildId: number, reason: string) => del(`staff/guilds/${guildId}`, reason);

export async function fetchStaffAudit(before?: number): Promise<StaffAuditEntry[]> {
  const result = await get<{ entries: StaffAuditEntry[]; users: ChatUser[] }>(`staff/audit${before ? `?before=${before}` : ""}`);
  addUsers(result.users);
  return result.entries;
}

export async function fetchStaffMembers(): Promise<StaffMember[]> {
  const list = await get<StaffMember[]>("staff/members");
  addUsers(list.map((m) => m.user));
  return list;
}
export const setStaffPermissions = (userId: number, permissions: number) => put(`staff/members/${userId}`, { permissions });

export const escalateReport = (guildId: number, reportId: number) => post(`guilds/${guildId}/reports/${reportId}/escalate`);
export const fetchChatFeatures = () => get<ChatFeatures>("staff/features");
export const updateChatFeatures = async (changes: Partial<ChatFeatures>): Promise<ChatFeatures> => {
  const features = await put<ChatFeatures>("staff/features", changes);
  chatStore.set((s) => ({ ...s, features }));
  return features;
};
