// This browser's chat device ID: random, kept in storage, sent with every
// chat request and the gateway identify. Staff and server bans can bar it.
// It is not a hardware ID (browsers have none to give): clearing site data
// makes a new one.
import { appStorage } from "../../../lib/storage";

const KEY = "breeze_chat_device";
let cached: string | null = null;

export function deviceId(): string {
  if (cached) return cached;
  const saved = appStorage().getItem(KEY);
  if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return (cached = saved);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  appStorage().setItem(KEY, id);
  return (cached = id);
}
