const ROUTE_ORDER = ['direct', 'wisp', 'wisp-pulsar', 'pulsar'];

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return String(url || ''); }
}

// Keep the automatic route order deterministic. In particular, a previous
// success must not push a tunnel ahead of the requested browser-direct attempt.
export function backendChain(url, explicit = 'auto', sticky = '') {
  if (explicit && explicit !== 'auto') return [explicit];
  return [...ROUTE_ORDER];
}
