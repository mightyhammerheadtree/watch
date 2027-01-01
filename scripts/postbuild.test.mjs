import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { runPostbuild } from "./postbuild.mjs";
import { generateManifest } from "./runtime-manifest.mjs";

function write(dist, rel, body) {
  const path = join(dist, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, body);
}

// The fingerprint scrub rewrites "scramjet" inside import specifiers, so a
// vendor file whose NAME contains it has to be renamed to match, or every
// import of it 404s ("could not start the proxy").
for (const target of ["svg", "normal"]) {
  test(`vendor imports still resolve after the scrub (${target})`, async () => {
    const dist = mkdtempSync(join(tmpdir(), "breeze-postbuild-"));
    try {
      write(dist, "index.html", '<html><link id="colorlink" rel="stylesheet" href="x.css"></html>');
      write(dist, "sw.js", "self.addEventListener('fetch',()=>{});");
      write(dist, "scramjet/scramjet.js", "globalThis.$scramjet={};");
      write(dist, "scramjet/scramjet.wasm", Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
      for (const f of ["controller.api.js", "controller.inject.js", "controller.sw.js"]) write(dist, `controller/${f}`, "0;");
      write(dist, "assets/vendor/scramjet-utils.mjs", "export class ManagedPlugin{}");
      write(dist, "assets/vendor/sapphire.mjs", 'import{ManagedPlugin as K}from"./scramjet-utils.mjs";export{K};');
      write(dist, "assets/app/index-abc.js", 'const p=await import(asset("assets/vendor/scramjet-utils.mjs"));export{p};');

      const log = console.log;
      console.log = () => {};
      try {
        await runPostbuild({ distDir: dist, target, manifest: generateManifest(), portable: true });
      } finally {
        console.log = log;
      }

      const vendor = join(dist, "assets", "vendor");
      const files = readdirSync(vendor).map((f) => join(vendor, f)).concat(join(dist, "assets/app/index-abc.js"));
      const referenced = new Set();
      for (const file of files) {
        for (const m of readFileSync(file, "utf8").matchAll(/(?:vendor\/|\.\/)([\w$-]+\.mjs)/g)) referenced.add(m[1]);
      }
      assert.ok(referenced.size > 0, "no vendor imports found to check");
      for (const name of referenced) assert.ok(existsSync(join(vendor, name)), `missing assets/vendor/${name}`);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
}

// Obfuscation moves string literals into an encoded table, where the scrub can
// no longer see them. A key written as `{scramjetPath: ..}` and read back as
// `rt.scramjetPath` (which the obfuscator turns into a table lookup) must be
// rewritten on both sides, so the scrub has to run before obfuscation.
test("an app chunk still reads the keys it writes after scrub + obfuscation", async () => {
  const dist = mkdtempSync(join(tmpdir(), "breeze-postbuild-"));
  try {
    write(dist, "index.html", '<html><link id="colorlink" rel="stylesheet" href="x.css"></html>');
    write(dist, "sw.js", "self.addEventListener('fetch',()=>{});");
    write(dist, "scramjet/scramjet.js", "globalThis.$scramjet={};");
    write(dist, "scramjet/scramjet.wasm", Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    for (const f of ["controller.api.js", "controller.inject.js", "controller.sw.js"]) write(dist, `controller/${f}`, "0;");
    write(dist, "assets/app/index-abc.js", 'const rt={scramjetPath:"ok"};globalThis.__out=rt.scramjetPath;');

    const log = console.log;
    console.log = () => {};
    try {
      await runPostbuild({ distDir: dist, target: "normal", manifest: generateManifest(), portable: true });
    } finally {
      console.log = log;
    }

    const ctx = { globalThis: {} };
    runInNewContext(readFileSync(join(dist, "assets/app/index-abc.js"), "utf8"), ctx);
    assert.equal(ctx.globalThis.__out, "ok");
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

// The Scramjet 1.1.0 engine (assets/legacy/) calls the 1.x globals and its
// IndexedDB by their real names, so the pass must ship it byte for byte and the
// guard must not fail the build over the vendor names inside it.
for (const target of ["svg", "normal"]) {
  test(`assets/legacy ships untouched (${target})`, async () => {
    const dist = mkdtempSync(join(tmpdir(), "breeze-postbuild-"));
    try {
      write(dist, "index.html", '<html><link id="colorlink" rel="stylesheet" href="x.css"></html>');
      write(dist, "sw.js", "self.addEventListener('fetch',()=>{});");
      write(dist, "scramjet/scramjet.js", "globalThis.$scramjet={};");
      write(dist, "scramjet/scramjet.wasm", Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
      for (const f of ["controller.api.js", "controller.inject.js", "controller.sw.js"]) write(dist, `controller/${f}`, "0;");
      write(dist, "assets/app/index-abc.js", 'const m=await import(asset("assets/legacy/boot.mjs"));export{m};');
      const legacy = {
        "assets/legacy/sj.all.js": 'globalThis.$scramjetLoadController=()=>({});const c={prefix:"/scramjet/"};',
        "assets/legacy/sw.js": 'importScripts("./sj.all.js");const{ScramjetServiceWorker}=$scramjetLoadWorker();',
        "assets/legacy/boot.mjs": "export const start=()=>globalThis.$scramjetLoadController();",
      };
      for (const [rel, body] of Object.entries(legacy)) write(dist, rel, body);

      const log = console.log;
      console.log = () => {};
      try {
        await runPostbuild({ distDir: dist, target, manifest: generateManifest(), portable: true });
      } finally {
        console.log = log;
      }

      for (const [rel, body] of Object.entries(legacy)) assert.equal(readFileSync(join(dist, rel), "utf8"), body, rel);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
}
