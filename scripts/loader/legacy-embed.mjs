// The Scramjet 1.1.0 engine's worker (assets/legacy/sw.js) as part of a loader
// build's own worker. A loader copy cannot register that worker by itself
// (worker scripts are fetched past the loader's worker, and the copy's host has
// no assets/legacy/), but the loader runs the build's worker as a payload and
// collects every listener it adds, so the 1.x one rides along there.

/** The one import assets/legacy/sw.js makes, replaced by the file it names. */
export const LEGACY_IMPORT = 'importScripts("./sj.all.js");';

/**
 * `worker` with `legacySw` appended, its import of sj.all.js replaced by
 * `sjAll`. Wrapped in a function of its own so its top-level names stay apart
 * from the 2.x worker's, with breeze$legacyBase telling it where its folder is
 * (the payload's registration is the copy's, at the build's root).
 */
export function embedLegacy(worker, legacySw, sjAll) {
  const at = legacySw.indexOf(LEGACY_IMPORT);
  if (at < 0 || legacySw.indexOf(LEGACY_IMPORT, at + 1) >= 0) throw new Error(`assets/legacy/sw.js must have exactly one ${LEGACY_IMPORT}`);
  if (/importScripts\s*\(/.test(legacySw.replace(LEGACY_IMPORT, ""))) throw new Error("assets/legacy/sw.js has an importScripts() this build cannot inline");
  const body = legacySw.replace(LEGACY_IMPORT, () => `\n${sjAll}\n;\n`);
  return (
    `${worker}\n;(function(){` +
    `var breeze$legacyBase=new URL("assets/legacy/",self.registration.scope).href;\n` +
    `${body}\n}).call(self);\n`
  );
}
