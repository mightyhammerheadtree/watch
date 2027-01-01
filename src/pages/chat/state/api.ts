// REST calls to /api/chat/…, with the account's bearer token. Errors become
// Error(serverMessage) so callers can show the reason as it is.
import { accountStore } from "../../../lib/account";
import { breezeApi } from "../../../lib/globals";
import { deviceId } from "./device";

export class ChatApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Body = FormData | Blob | Record<string, unknown> | unknown[] | undefined;

/** `reason` goes to the audit log (X-Audit-Reason), for moderation calls. */
export async function request<T>(method: string, path: string, body?: Body, reason?: string): Promise<T> {
  const headers: Record<string, string> = {};
  const token = accountStore.get()?.token;
  if (token) headers.authorization = `Bearer ${token}`;
  if (reason) headers["x-audit-reason"] = encodeURIComponent(reason.slice(0, 512));
  headers["x-breeze-device"] = deviceId();
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body instanceof Blob) {
    payload = body;
    headers["content-type"] = body.type || "application/octet-stream";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(breezeApi(`/api/chat/${path}`), { method, headers, body: payload });
  } catch {
    throw new ChatApiError(0, "couldn't reach the server");
  }
  if (response.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // empty or not json
  }
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : `something went wrong (${response.status})`;
    throw new ChatApiError(response.status, message);
  }
  return data as T;
}

export const get = <T,>(path: string) => request<T>("GET", path);
export const post = <T,>(path: string, body?: Body, reason?: string) => request<T>("POST", path, body ?? {}, reason);
export const put = <T,>(path: string, body?: Body, reason?: string) => request<T>("PUT", path, body, reason);
export const patch = <T,>(path: string, body?: Body, reason?: string) => request<T>("PATCH", path, body, reason);
export const del = <T,>(path: string, reason?: string) => request<T>("DELETE", path, undefined, reason);
