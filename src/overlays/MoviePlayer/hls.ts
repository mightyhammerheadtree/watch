// hls.js is loaded from jsDelivr the first time a stream needs it, as the
// legacy player did; it is not bundled.
export const HLS_SRC = "https://cdn.jsdelivr.net/npm/hls.js@1";

export type HlsErrorData = { fatal: boolean; type?: string; details?: string };

export interface HlsInstance {
  loadSource(url: string): void;
  attachMedia(media: HTMLMediaElement): void;
  on(event: string, handler: (event: string, data: HlsErrorData) => void): void;
  destroy(): void;
}

export interface HlsStatic {
  new (config?: Record<string, unknown>): HlsInstance;
  isSupported(): boolean;
  Events: { MANIFEST_PARSED: string; ERROR: string };
}

declare global {
  interface Window {
    Hls?: HlsStatic;
  }
}

let pending: Promise<HlsStatic> | null = null;

export function loadHls(): Promise<HlsStatic> {
  if (pending) return pending;
  pending = new Promise<HlsStatic>((resolve, reject) => {
    if (window.Hls) {
      resolve(window.Hls);
      return;
    }
    const script = document.createElement("script");
    script.src = HLS_SRC;
    script.onload = () => (window.Hls ? resolve(window.Hls) : fail());
    script.onerror = fail;
    document.head.append(script);
    // A failed load is forgotten, so the next stream tries the CDN again.
    function fail() {
      pending = null;
      script.remove();
      reject(new Error("failed to load player"));
    }
  });
  return pending;
}

export function resetHlsForTests(): void {
  pending = null;
}
