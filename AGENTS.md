# Agent Instructions

## Icons

The site uses **Discord's own icon set**. Icons live in a single SVG sprite at `assets/icons/discord/sprite.svg`, built by `scripts/build-icons.mjs` from the library `scripts/discord-icons.json`.

### Key rules

- **Library**: `scripts/discord-icons.json` maps a Discord component name (`PlayIcon`, `MicrophoneSlashIcon`) to its paths. `"source": "holt"` entries are every icon [holt](https://github.com/y9x/holt) ripped from Discord's web bundle (`main/src/pages/chat`); `"source": "discord"` entries come straight from the bundle. `module` is the webpack module id.
- **Adding icons**: Map the sprite id to a library name in `ICONS` in `scripts/build-icons.mjs`, add the id to `ICON_NAMES` in `src/ui/Icon.tsx`, then run `npm run build:icons`. Never edit the sprite SVG directly, never hand-draw a glyph.
- **Missing glyph**: Pull it from Discord's client. The web bundle (`discord.com/app` → `assets/web.*.js`) lists every icon as `"./NameIcon.web.tsx":["<module>",[<chunk>]]`; the module defines it as `NameIcon:function(e){…("path",{…d:"…"})}`. Lazy chunks load from `discord.com/assets/<hash>.js`, with the hash from the `p.u` chunk map in `web.*.js`. Copy the paths (and `fillRule:"evenodd"`) into the library.
- **Style**: Glyphs are Discord's filled 24×24 paths in `currentColor`; no strokes.
- **Naming**: Sprite symbol IDs are kebab-case (`arrow-left`, `volume-high`); library keys keep Discord's names.
- **PNG reference**: The repo `discord-icons/` has extracted PNGs and SVGs for visual reference. Don't ship these; they're dev-only.
