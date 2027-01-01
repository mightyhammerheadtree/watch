import { useSyncExternalStore } from "react";

// A minimal external store for useSyncExternalStore: no state library is
// allowed, and the stores here are small plain objects.
export type Store<T> = {
  get(): T;
  set(next: T | ((state: T) => T)): void;
  subscribe(listener: () => void): () => void;
  use<U>(select: (state: T) => U): U;
};

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();

  const get = () => state;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const set = (next: T | ((state: T) => T)) => {
    const value = typeof next === "function" ? (next as (state: T) => T)(state) : next;
    if (Object.is(value, state)) return;
    state = value;
    // Copied so a listener that unsubscribes mid-notify cannot skip another.
    for (const listener of [...listeners]) listener();
  };
  // The selector must return a stable reference (a field, not a fresh object),
  // or useSyncExternalStore will re-render forever.
  const use = <U,>(select: (state: T) => U): U => useSyncExternalStore(subscribe, () => select(state));

  return { get, set, subscribe, use };
}
