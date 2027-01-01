// The signed-in account: a bearer token and the profile it belongs to, kept in
// localStorage (breeze_account) so a reload stays signed in. Every call goes
// to /api/account/… on the backend (server/accounts.ts) through breezeApi, so
// the CDN build talks to its API host like everything else.
import { createStore } from "../stores/createStore";
import { breezeApi } from "./globals";
import { appStorage } from "./storage";

export const ACCOUNT_KEY = "breeze_account";
/** The server's limit for one save (server/accounts.ts SAVE_MAX_BYTES). */
export const SAVE_MAX_BYTES = 8 * 1024 * 1024;

export type Profile = {
  username: string;
  displayName: string;
  bio: string;
  /** Root-relative api paths; pass them through mediaUrl. */
  avatar: string | null;
  banner: string | null;
  createdAt: number;
};

export type SaveInfo = { key: string; size: number; updatedAt: number };

type Account = { token: string; user: Profile } | null;

function isProfile(value: unknown): value is Profile {
  if (!value || typeof value !== "object") return false;
  const user = value as Record<string, unknown>;
  return typeof user.username === "string" && typeof user.displayName === "string" && typeof user.bio === "string";
}

function read(): Account {
  try {
    const saved: unknown = JSON.parse(appStorage().getItem(ACCOUNT_KEY) || "null");
    if (saved && typeof saved === "object" && "token" in saved && "user" in saved) {
      const { token, user } = saved;
      if (typeof token === "string" && isProfile(user)) return { token, user };
    }
  } catch {
    // unreadable: signed out
  }
  return null;
}

export const accountStore = createStore<Account>(read());
export const useAccount = () => accountStore.use((state) => state);

function persist(next: Account): void {
  accountStore.set(next);
  try {
    if (next) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next));
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    // storage blocked: signed in for this page only
  }
}

function setUser(user: Profile): void {
  const current = accountStore.get();
  if (current) persist({ ...current, user });
}

// Throws an Error whose message is the server's short, lowercase reason, ready
// for the settings status line. A 401 on a signed-in call means the session
// is gone (signed out elsewhere, expired), so it signs this device out too.
async function request(path: string, init: RequestInit = {}, auth = true): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = accountStore.get()?.token;
  if (auth && token) headers.set("authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(breezeApi(`/api/account/${path}`), { ...init, headers });
  } catch {
    throw new Error("couldn't reach the server");
  }
  if (response.ok) return response;
  if (response.status === 401 && auth) persist(null);
  let message = `something went wrong (${response.status})`;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string") message = body.error;
  } catch {
    // not json
  }
  throw new Error(message);
}

async function userFrom(response: Response): Promise<Profile> {
  const body: unknown = await response.json();
  if (body && typeof body === "object" && "user" in body && isProfile(body.user)) return body.user;
  throw new Error("unexpected reply from the server");
}

const jsonBody = (value: unknown): RequestInit => ({
  body: JSON.stringify(value),
  headers: { "content-type": "application/json" },
});

export async function signIn(username: string, password: string, create: boolean): Promise<void> {
  const response = await request(create ? "register" : "login", { method: "POST", ...jsonBody({ username, password }) }, false);
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("token" in body) || typeof body.token !== "string" || !("user" in body) || !isProfile(body.user)) {
    throw new Error("unexpected reply from the server");
  }
  persist({ token: body.token, user: body.user });
}

export function signOut(): void {
  const token = accountStore.get()?.token;
  persist(null);
  if (token) {
    void fetch(breezeApi("/api/account/logout"), { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  }
}

/** Picks up profile changes made on another device. */
export async function refreshAccount(): Promise<void> {
  if (accountStore.get()) setUser(await userFrom(await request("me")));
}

export async function updateProfile(fields: { displayName?: string; bio?: string }): Promise<Profile> {
  const user = await userFrom(await request("me", { method: "PATCH", ...jsonBody(fields) }));
  setUser(user);
  return user;
}

export async function setImage(kind: "avatar" | "banner", image: Blob | null): Promise<void> {
  const init: RequestInit = image ? { method: "PUT", body: image, headers: { "content-type": image.type } } : { method: "DELETE" };
  setUser(await userFrom(await request(`me/${kind}`, init)));
}

export const mediaUrl = (path: string | null): string => (path ? breezeApi(path) : "");

export async function listSaves(): Promise<SaveInfo[]> {
  const body: unknown = await (await request("saves")).json();
  return body && typeof body === "object" && "saves" in body && Array.isArray(body.saves) ? (body.saves as SaveInfo[]) : [];
}

export async function uploadSave(key: string, data: Blob): Promise<SaveInfo> {
  if (data.size > SAVE_MAX_BYTES) {
    throw new Error(`too big to save (${formatBytes(data.size)}, max ${formatBytes(SAVE_MAX_BYTES)})`);
  }
  const response = await request(`saves/${key}`, { method: "PUT", body: data, headers: { "content-type": "application/octet-stream" } });
  return (await response.json()) as SaveInfo;
}

export async function downloadSave(key: string): Promise<Blob> {
  return (await request(`saves/${key}`)).blob();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Pictures are cropped to the shape they are shown in (centre crop, never
// upscaled) and re-encoded before upload, so a phone photo becomes a few
// dozen KB and the server never has to decode an image. WebP where the
// browser can encode it, JPEG where it cannot (Safari).
export async function prepareImage(file: Blob, width: number, height: number): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("that image couldn't be read");
  }
  const wide = bitmap.width / bitmap.height > width / height;
  const cropW = wide ? bitmap.height * (width / height) : bitmap.width;
  const cropH = wide ? bitmap.height : bitmap.width * (height / width);
  const outW = Math.max(1, Math.round(Math.min(width, cropW)));
  const outH = Math.max(1, Math.round(outW * (height / width)));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("that image couldn't be read");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (bitmap.width - cropW) / 2, (bitmap.height - cropH) / 2, cropW, cropH, 0, 0, outW, outH);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await encode("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!blob) throw new Error("that image couldn't be read");
  return blob;
}
