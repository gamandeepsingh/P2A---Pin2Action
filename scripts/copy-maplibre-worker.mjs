// MapLibre v6 runs tile parsing in a module Web Worker. Bundlers don't emit it
// automatically, so serve the installed version's worker from /vendor/maplibre/.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const dist = path.dirname(require.resolve("maplibre-gl/package.json")) + "/dist";
const out = path.join(process.cwd(), "public", "vendor", "maplibre");
mkdirSync(out, { recursive: true });
copyFileSync(path.join(dist, "maplibre-gl-worker.mjs"), path.join(out, "maplibre-gl-worker.mjs"));
console.log("maplibre worker copied to public/vendor/maplibre/");
