// Cloudflare cache settings for every backend host at once: a Cache Rule that
// never caches /blox/ and /api/ (Cloudflare caches .js/.wasm by default, so a
// routing hiccup that answers with the cover site's HTML gets stuck for hours),
// and optionally a full purge of each zone.
//
// Hosts are every pool "api" in backends.json, all profiles, unless --hosts
// names them. Zones are found from the token, so one run covers every domain.
//
//   CLOUDFLARE_API_TOKEN=… node scripts/cloudflare-cache.mjs            # dry run: what would change
//   CLOUDFLARE_API_TOKEN=… node scripts/cloudflare-cache.mjs --apply    # write the rule
//   CLOUDFLARE_API_TOKEN=… node scripts/cloudflare-cache.mjs --apply --purge
//   … --hosts a.example.com,b.example.com
//
// Token permissions: Zone › Zone › Read, Zone › Cache Rules › Edit, Zone › Cache Purge › Purge
// (all zones, or the backend zones).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const REF = "breeze_bypass_backend";
const PHASE = "http_request_cache_settings";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const apply = flag("--apply");
const purge = flag("--purge");
const token = process.env.CLOUDFLARE_API_TOKEN || (option("--token-file") && readFileSync(option("--token-file"), "utf8").trim());
if (!token) {
  console.error("Set CLOUDFLARE_API_TOKEN or pass --token-file <path>.");
  process.exit(1);
}
if (purge && !apply) {
  console.error("--purge only runs with --apply.");
  process.exit(1);
}

function backendHosts() {
  const listed = option("--hosts");
  if (listed) return listed.split(",").map((host) => host.trim().toLowerCase()).filter(Boolean);
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const { backends } = JSON.parse(readFileSync(join(root, "backends.json"), "utf8"));
  const hosts = new Set();
  for (const profile of Object.values(backends ?? {})) {
    for (const entry of profile.pool ?? []) {
      if (entry.api) hosts.add(new URL(entry.api).hostname.toLowerCase());
    }
  }
  return [...hosts];
}

async function cf(path, method = "GET", body) {
  const response = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) {
    const error = new Error(`${method} ${path}: HTTP ${response.status} ${JSON.stringify(data.errors ?? [])}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function allZones() {
  const zones = [];
  for (let page = 1; ; page++) {
    const data = await cf(`/zones?per_page=50&page=${page}`);
    zones.push(...data.result);
    if (page >= (data.result_info?.total_pages ?? 1)) return zones;
  }
}

function ruleFor(hosts) {
  const scope = `http.host in {${hosts.map((host) => JSON.stringify(host)).join(" ")}}`;
  return {
    ref: REF,
    description: "breeze: never cache the backend (/blox/, /api/)",
    expression: `(${scope}) and (starts_with(http.request.uri.path, "/blox/") or starts_with(http.request.uri.path, "/api/"))`,
    action: "set_cache_settings",
    action_parameters: { cache: false },
    enabled: true,
  };
}

// The phase entrypoint holds every cache rule of the zone; PUT replaces it
// whole, so keep the others as they are and swap only ours (matched by ref).
const KEPT_FIELDS = ["id", "ref", "description", "expression", "action", "action_parameters", "enabled", "logging"];

async function upsertRule(zone, hosts) {
  const path = `/zones/${zone.id}/rulesets/phases/${PHASE}/entrypoint`;
  let current = { rules: [] };
  try {
    current = (await cf(path)).result;
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  const others = (current.rules ?? [])
    .filter((rule) => rule.ref !== REF)
    .map((rule) => Object.fromEntries(KEPT_FIELDS.filter((key) => key in rule).map((key) => [key, rule[key]])));
  const rule = ruleFor(hosts);
  const rules = current.rules ?? [];
  const existing = rules.find((entry) => entry.ref === REF);
  const same =
    existing === rules.at(-1) && existing?.expression === rule.expression && existing.enabled && existing.action_parameters?.cache === false;
  if (same) return "unchanged";
  if (!apply) return existing ? "would update" : "would add";
  // Every matching cache rule applies and a later one overrides an earlier
  // one, so ours goes last: no other rule can turn caching back on for these paths.
  await cf(path, "PUT", { name: current.name ?? "default", rules: [...others, rule] });
  return existing ? "updated" : "added";
}

const hosts = backendHosts();
const zones = await allZones();
const byZone = new Map();
const missing = [];
for (const host of hosts) {
  const zone = zones
    .filter((entry) => host === entry.name || host.endsWith(`.${entry.name}`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (!zone) {
    missing.push(host);
    continue;
  }
  if (!byZone.has(zone.id)) byZone.set(zone.id, { zone, hosts: [] });
  byZone.get(zone.id).hosts.push(host);
}

let failed = 0;
for (const { zone, hosts: zoneHosts } of byZone.values()) {
  try {
    const result = await upsertRule(zone, zoneHosts);
    let line = `${zone.name}: rule ${result}`;
    if (purge) {
      await cf(`/zones/${zone.id}/purge_cache`, "POST", { purge_everything: true });
      line += ", cache purged";
    }
    console.log(`${line} (${zoneHosts.join(", ")})`);
  } catch (error) {
    failed++;
    console.error(`${zone.name}: ${error.message}`);
  }
}
for (const host of missing) console.error(`${host}: no zone this token can see`);
if (!apply) console.log("\nDry run. Pass --apply to write (and --purge to purge each zone).");
if (failed || missing.length) process.exit(1);
