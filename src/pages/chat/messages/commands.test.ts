import { describe, expect, it } from "vitest";
import { ChannelType, type Channel, type ChatUser, type Member, type Role } from "../../../lib/chat-protocol";
import { EMPTY_STATE, type ChatState } from "../state";
import { activeOption, COMMANDS, parseDuration, parseOptions, splitCommand } from "./commands";

const user = (id: number, username: string, displayName = ""): ChatUser => ({ id, username, displayName, bio: "", avatar: null, banner: null, createdAt: 0 }) as ChatUser;
const member = (userId: number, nick = ""): Member => ({ guildId: 1, userId, nick, roles: [], joinedAt: 0, timeoutUntil: 0, mute: false, deaf: false }) as Member;
const role = (id: number, name: string, everyone = false): Role => ({ id, guildId: 1, name, color: 0, hoist: false, mentionable: false, permissions: 0, position: id, everyone }) as Role;
const channel = { id: 10, guildId: 1, type: ChannelType.TEXT, name: "general", recipientIds: [], overwrites: [] } as unknown as Channel;

const state: ChatState = {
  ...EMPTY_STATE,
  users: { 1: user(1, "alice"), 2: user(2, "bob", "Bobby"), 3: user(3, "carol") },
  members: { 1: { 1: member(1), 2: member(2), 3: member(3, "Big Carol") } },
  roles: { 100: role(100, "@everyone", true), 101: role(101, "Senior Mod") },
  channels: { 10: channel },
};
const command = (name: string) => COMMANDS.find((c) => c.name === name)!;
const parse = (name: string, rest: string) => parseOptions(command(name), rest, channel, state);

describe("slash commands", () => {
  it("reads durations, bare numbers as minutes, and rejects junk", () => {
    expect(parseDuration("90s")).toBe(90);
    expect(parseDuration("1h30m")).toBe(5400);
    expect(parseDuration("2d")).toBe(172_800);
    expect(parseDuration("15")).toBe(900);
    expect(parseDuration("soon")).toBeNull();
    expect(parseDuration("10mx")).toBeNull();
  });

  it("splits the name from the rest only for a leading slash", () => {
    expect(splitCommand("/timeout bob 10m")).toEqual({ name: "timeout", rest: "bob 10m" });
    expect(splitCommand("not /a command")).toBeNull();
  });

  it("matches people by username, @username or a nickname with spaces, and keeps the reason whole", () => {
    const parsed = parse("timeout", "@bob 10m being  rude, \"again\"");
    expect("values" in parsed && parsed.values.user?.id).toBe(2);
    expect("values" in parsed && parsed.values.duration).toBe(600);
    expect("values" in parsed && parsed.values.reason).toBe('being  rude, "again"');
    const nick = parse("kick", "Big Carol spam");
    expect("values" in nick && nick.values.user?.id).toBe(3);
    expect("values" in nick && nick.values.reason).toBe("spam");
  });

  it("matches role names with spaces and choice options", () => {
    const parsed = parse("role", "add alice Senior Mod");
    expect("values" in parsed && parsed.values.action).toBe("add");
    expect("values" in parsed && parsed.values.role?.id).toBe(101);
  });

  it("explains what's missing or wrong", () => {
    expect(parse("timeout", "bob")).toEqual({ error: expect.stringContaining("duration") });
    expect(parse("kick", "nobody")).toEqual({ error: expect.stringContaining('no user called "nobody"') });
    expect(parse("purge", "500")).toEqual({ error: expect.stringContaining("1–100") });
    expect(parse("role", "give alice Senior Mod")).toEqual({ error: expect.stringContaining("add, remove") });
  });

  it("points the hint at the option being typed", () => {
    expect(activeOption(command("timeout"), "")).toBe(0);
    expect(activeOption(command("timeout"), "bo")).toBe(0);
    expect(activeOption(command("timeout"), "bob ")).toBe(1);
    expect(activeOption(command("timeout"), "bob 10m because")).toBe(2);
  });

  it("escapes the shrug so markdown keeps its arms", () => {
    expect(command("shrug").run({ channel, state }, { message: "ok" })).toEqual({ send: "ok ¯\\\\\\_(ツ)\\_/¯" });
  });
});
