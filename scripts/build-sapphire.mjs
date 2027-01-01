// Bundles @x8r/sapphire (TypeScript source) into one browser module,
// assets/vendor/sapphire.mjs. Run: npm run build:sapphire
//
// Sapphire extends Scramjet's ManagedPlugin. Breeze already vendors that class
// in scramjet-utils.mjs, so the import is pointed there instead of bundling a
// second copy that the controller would not recognise.
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHARED = "./scramjet-utils.mjs";

await build({
  entryPoints: [join(root, "node_modules/@x8r/sapphire/src/index.ts")],
  outfile: join(root, "assets/vendor/sapphire.mjs"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  plugins: [
    {
      name: "shared-scramjet-controller",
      setup(builder) {
        builder.onResolve({ filter: /^@mercuryworkshop\/scramjet-controller$/ }, () => ({
          path: SHARED,
          external: true,
        }));
      },
    },
  ],
});

console.log("wrote assets/vendor/sapphire.mjs");
