import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Static build: there is no API server to spawn or proxy to. `npm run dev`
// serves the app alone; assets/js/b.config.js routes /api/… fetches to the
// in-browser API (src/lib/static-api.ts), and the proxy engine rides public
// Wisp relays / Pulsar (src/pages/browser/static-transport.ts).
export default defineConfig({
  base: "./",
  plugins: [react()],
  publicDir: false,
  server: {
    port: 5173,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsDir: "assets/app",
    target: "es2022",
    sourcemap: false,
  },
});
