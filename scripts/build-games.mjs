// Scan vendor/games/ and emit assets/json/games.json.
// Three sources: top-level game folders, atlas-games sub-folders, and
// standalone HTML files in the html/ directory. Duplicates are resolved
// by keeping the first occurrence (top-level wins over atlas/html).

import { readdirSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GAMES_DIR = join(ROOT, "vendor", "games");
const OUT = join(ROOT, "assets", "json", "games.json");

const SKIP = new Set(["atlas-games", "html"]);

// Entries that aren't playable games: a site mirror and an empty Flash loader.
const HIDDEN = new Set(["3kh0v4", "WAFLASH"]);

const NAME_OVERRIDES = {
  "1on1soccer": "1 on 1 Soccer",
  "1v1lol": "1v1.LOL",
  "2048-Cupcakes": "2048 Cupcakes",
  "2drocketleague": "2D Rocket League",
  "3kh0v4": "3kh0 v4",
  "8ball": "8 Ball Pool",
  "achieveunlocked": "Achievement Unlocked",
  "achieveunlocked2": "Achievement Unlocked 2",
  "ageofwar": "Age of War",
  "ageofwar2": "Age of War 2",
  "alienhom": "Alien Hominid",
  "alienshooter": "Alien Shooter",
  "amongus": "Among Us",
  "asmallworldcup": "A Small World Cup",
  "awesometanks": "Awesome Tanks",
  "awesometanks2": "Awesome Tanks 2",
  "basketballstars": "Basketball Stars",
  "basketbros": "Basket Bros",
  "basketrandom": "Basket Random",
  "bit-planes": "Bit Planes",
  "bitlife": "BitLife",
  "blockblast": "Block Blast",
  "bloontd5": "Bloons TD 5",
  "bloxorz": "Bloxorz",
  "bottleflipidle": "Bottle Flip Idle",
  "boxingphysics2": "Boxing Physics 2",
  "bottleflip": "Bottle Flip 3D",
  "boxingrandom": "Boxing Random",
  "btd": "Bloons TD",
  "btd2": "Bloons TD 2",
  "btd3": "Bloons TD 3",
  "btd4": "Bloons TD 4",
  "btd5": "Bloons TD 5",
  "btts": "Break the Stacks",
  "burritobison": "Burrito Bison",
  "classicube": "ClassiCube",
  "clusterrush": "Cluster Rush",
  "cookieclicker": "Cookie Clicker",
  "crazycattle": "Crazy Cattle",
  "crazyflips3d": "Crazy Flips 3D",
  "cubefield": "Cubefield",
  "dadish": "Dadish",
  "dadish-2": "Dadish 2",
  "dadish3": "Dadish 3",
  "death-run-3d": "Death Run 3D",
  "deepersleep": "Don't Escape 2",
  "deepsleep": "Don't Escape",
  "drift-boss": "Drift Boss",
  "driftboss": "Drift Boss",
  "drivemad": "Drive Mad",
  "ducklife": "Duck Life",
  "eggycar": "Eggy Car",
  "fancypants": "Fancy Pants Adventures",
  "fireboywatergirl": "Fireboy & Watergirl",
  "five-nights-at-winstons": "Five Nights at Winston's",
  "fnaf": "Five Nights at Freddy's",
  "fnaf2": "Five Nights at Freddy's 2",
  "fnaf3": "Five Nights at Freddy's 3",
  "fnaf4": "Five Nights at Freddy's 4",
  "fnf": "Friday Night Funkin'",
  "fnf-bang-bang": "FNF Bang Bang",
  "fnf-vs-impostor": "FNF VS Impostor",
  "football-bros": "Football Bros",
  "funnyshooter": "Funny Shooter",
  "gd": "Geometry Dash",
  "getawayshooter": "Getaway Shooter",
  "gladihoppers": "Gladihoppers",
  "gunmayhem": "Gun Mayhem",
  "gunmayhem2": "Gun Mayhem 2",
  "houseofhazards": "House of Hazards",
  "impossiblequiz": "The Impossible Quiz",
  "impossiblequiz2": "The Impossible Quiz 2",
  "insaneorb": "Insane Orb",
  "interactivebuddy": "Interactive Buddy",
  "interactivebuddy2": "Interactive Buddy 2",
  "learntofly": "Learn to Fly",
  "learntofly2": "Learn to Fly 2",
  "minecrafttowerdefense": "Minecraft Tower Defense",
  "monkeymart": "Monkey Mart",
  "motox3m": "Moto X3M",
  "motox3m-pool": "Moto X3M Pool Party",
  "motox3m-spooky": "Moto X3M Spooky",
  "motox3m-winter": "Moto X3M Winter",
  "motox3m2": "Moto X3M 2",
  "motox3m3": "Moto X3M 3",
  "noomiclone": "Noomiclone",
  "nzp": "NZP: Nazi Zombies Portable",
  "orangeroulette": "Orange Roulette",
  "ovo": "OvO",
  "owt1": "OWT 1",
  "owt2": "OWT 2",
  "papaburger": "Papa's Burgeria",
  "papaCheese": "Papa's Cheeseria",
  "papaCupcake": "Papa's Cupcakeria",
  "papaDonut": "Papa's Donuteria",
  "papafreezer": "Papa's Freezeria",
  "papaHotDog": "Papa's Hot Doggeria",
  "papapancake": "Papa's Pancakeria",
  "papaPastaria": "Papa's Pastaria",
  "papapizzera": "Papa's Pizzeria",
  "papasbakeria": "Papa's Bakeria",
  "papasburgeria": "Papa's Burgeria",
  "papascheeseria": "Papa's Cheeseria",
  "papaScooperia": "Papa's Scooperia",
  "papasdonuteria": "Papa's Donuteria",
  "papasfreezeria": "Papa's Freezeria",
  "papashotdogeria": "Papa's Hot Doggeria",
  "papaspancakeria": "Papa's Pancakeria",
  "papaspastaria": "Papa's Pastaria",
  "papaspizzeria": "Papa's Pizzeria",
  "papasscooperia": "Papa's Scooperia",
  "papassushiria": "Papa's Sushiria",
  "papaSushiria": "Papa's Sushiria",
  "papaswingeria": "Papa's Wingeria",
  "papaTacoMia": "Papa's Taco Mia!",
  "papaWingeria": "Papa's Wingeria",
  "paperio": "Paper.io",
  "paperio2": "Paper.io 2",
  "papery-planes": "Paper Planes",
  "picoschool": "Pico's School",
  "pizzatron3000": "Pizzatron 3000",
  "pokemon": "Pokémon",
  "polytrack": "PolyTrack",
  "portalflash": "Portal: The Flash Version",
  "profootball": "Pro Football",
  "qwop": "QWOP",
  "rb-college": "Retro Bowl College",
  "recoil": "Recoil",
  "retro-bowl": "Retro Bowl",
  "riddleschool": "Riddle School",
  "riddleschool2": "Riddle School 2",
  "riddleschool3": "Riddle School 3",
  "roaring-knight-simulator": "Roaring Knight Simulator",
  "rocketleague": "Rocket League",
  "rooftopsnipers": "Rooftop Snipers",
  "rooftopsnipers2": "Rooftop Snipers 2",
  "sandboxels": "Sandboxels",
  "sandtris": "Sandtris",
  "sk": "Smash Karts",
  "skibiditoilet": "Skibidi Toilet",
  "sm63": "Super Mario 63",
  "snowrider": "Snow Rider",
  "soccerrandom": "Soccer Random",
  "sportsheadssoccer": "Sports Heads: Football Championship",
  "ssf": "Super Smash Flash",
  "ssf2": "Super Smash Flash 2",
  "superhot": "SUPERHOT",
  "supermario64": "Super Mario 64",
  "territorial": "Territorial.io",
  "tetris": "Tetris",
  "tic-tac-toe": "Tic Tac Toe",
  "timeshooter1": "Time Shooter",
  "timeshooter2": "Time Shooter 2",
  "timeshooter3": "Time Shooter 3",
  "tinyfishing": "Tiny Fishing",
  "tosstheturtle": "Toss the Turtle",
  "trees-hate-you": "Trees Hate You",
  "trickyball": "Tricky Ball",
  "tubejumpers": "Tube Jumpers",
  "undertale-last-breath": "Undertale Last Breath",
  "undertale-yellow": "Undertale Yellow",
  "vex": "Vex",
  "vex2": "Vex 2",
  "vex6": "Vex 6",
  "volleyrandom": "Volley Random",
  "wackyflip": "Wacky Flip",
  "wastedsky": "Wasted Sky",
  "whackboss": "Whack Your Boss",
  "whackcomputer": "Whack Your Computer",
  "wheeliebike": "Wheelie Bike",
  "wordle": "Wordle",
  "worldhardgame": "World's Hardest Game",
  "worldshardestgame": "World's Hardest Game",
  "yetanotherworld": "Yet Another World",
  "yohoho": "Yo Ho Ho",
};

function titleCase(slug) {
  if (NAME_OVERRIDES[slug]) return NAME_OVERRIDES[slug];
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const IMG_DIR = join(ROOT, "assets", "img", "games");
const IMG_EXTS = [".png", ".jpg", ".jpeg", ".webp"];

// Duplicate copies of a game reuse the cover art of the original.
const IMAGE_ALIASES = {
  "bloontd5": "btd5",
  "drift-boss": "driftboss",
  "papaburger": "papasburgeria",
  "papaCheese": "papascheeseria",
  "papaDonut": "papasdonuteria",
  "papafreezer": "papasfreezeria",
  "papaHotDog": "papashotdogeria",
  "papapancake": "papaspancakeria",
  "papaPastaria": "papaspastaria",
  "papapizzera": "papaspizzeria",
  "papaScooperia": "papasscooperia",
  "papaSushiria": "papassushiria",
  "papaWingeria": "papaswingeria",
  "worldhardgame": "worldshardestgame",
};

function findImage(id) {
  id = IMAGE_ALIASES[id] ?? id;
  for (const ext of IMG_EXTS) {
    if (existsSync(join(IMG_DIR, id + ext))) return `/assets/img/games/${id}${ext}`;
  }
  return undefined;
}

const seen = new Set();
const entries = [];

function add(id, path) {
  if (seen.has(id) || HIDDEN.has(id)) return;
  seen.add(id);
  const img = findImage(id);
  const entry = { id, name: titleCase(id), path };
  if (img) entry.img = img;
  entries.push(entry);
}

// 1. Top-level game folders
for (const d of readdirSync(GAMES_DIR, { withFileTypes: true })) {
  if (!d.isDirectory() || SKIP.has(d.name)) continue;
  if (existsSync(join(GAMES_DIR, d.name, "index.html"))) {
    add(d.name, `${d.name}/index.html`);
  }
}

// 2. atlas-games sub-folders
const atlasDir = join(GAMES_DIR, "atlas-games");
if (existsSync(atlasDir)) {
  for (const d of readdirSync(atlasDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    if (existsSync(join(atlasDir, d.name, "index.html"))) {
      add(d.name, `atlas-games/${d.name}/index.html`);
    }
  }
}

// 3. Standalone HTML files
const htmlDir = join(GAMES_DIR, "html");
if (existsSync(htmlDir)) {
  for (const f of readdirSync(htmlDir)) {
    if (!f.endsWith(".html")) continue;
    const id = f.replace(/\.html$/, "");
    add(id, `html/${f}`);
  }
}

entries.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(entries, null, 2) + "\n");
console.log(`[build-games] wrote ${entries.length} games to assets/json/games.json`);
