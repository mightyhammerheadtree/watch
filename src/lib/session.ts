// The stale-response guard the legacy pages used: they bumped a `session`
// counter on every view change and dropped any response whose session was no
// longer current, so a slow request could not paint over the view the user had
// moved on to. Each load takes a token with next(); invalidate() (on unmount
// or close) retires every token.
export type Session = { next(): number; current(): number; isCurrent(token: number): boolean; invalidate(): void };

export function createSession(): Session {
  let value = 0;
  return {
    next: () => ++value,
    current: () => value,
    isCurrent: (token) => token === value,
    invalidate: () => {
      value++;
    },
  };
}
