// Every app URL is document-relative so the same bundle works at the server root,
// inside the about:blank/blob launcher and at a deep CDN path (index.svg).
export function asset(path: string): string {
  if (path.startsWith("/")) throw new Error(`asset(): use a relative path, got ${path}`);
  return window.breezeConfig?.cdn?.(path) || new URL(path, document.baseURI).href;
}
