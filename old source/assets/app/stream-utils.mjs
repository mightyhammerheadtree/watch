const PROXY_PATH = /\/proxy\/?$/i;
const VIDEO_EXTENSIONS = /\.(?:mp4|m4v|webm)(?:[?#]|$)/i;
const HLS_EXTENSION = /\.m3u8(?:[?#]|$)/i;

export function unwrapProxyTarget(url, maxDepth = 3) {
  let candidate = String(url || '');
  for (let depth = 0; depth < maxDepth; depth += 1) {
    try {
      const parsed = new URL(candidate);
      if (!PROXY_PATH.test(parsed.pathname)) break;
      const nested = parsed.searchParams.get('url') || parsed.searchParams.get('src') || parsed.searchParams.get('file');
      if (!nested || nested === candidate) break;
      candidate = nested;
    } catch {
      break;
    }
  }
  return candidate;
}

export function streamType(url, type = '') {
  const kind = String(type || '').toLowerCase();
  if (/embed|iframe|html/.test(kind)) return 'iframe';
  if (/mpegurl|hls|m3u8/.test(kind)) return 'hls';

  const mediaUrl = unwrapProxyTarget(url);
  if (HLS_EXTENSION.test(mediaUrl)) return 'hls';
  if (VIDEO_EXTENSIONS.test(mediaUrl)) return 'mp4';

  // Some provider responses carry an embed URL without a separate type.
  try {
    const path = new URL(mediaUrl).pathname;
    if (/\/(?:embed|player|e)\//i.test(path)) return 'iframe';
  } catch {}
  return 'mp4';
}

export function isHlsTextResponse({ responseType, type, url, contentType } = {}) {
  if (responseType === 'text') return true;
  if (/manifest|level|audiotrack|subtitletrack/i.test(String(type || ''))) return true;
  if (HLS_EXTENSION.test(unwrapProxyTarget(url))) return true;
  return /mpegurl/i.test(String(contentType || ''));
}
