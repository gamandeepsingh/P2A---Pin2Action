import { setWorkerUrl } from "maplibre-gl";

/** Served by scripts/copy-maplibre-worker.mjs (postinstall). */
export const MAPLIBRE_WORKER_URL = "/vendor/maplibre/maplibre-gl-worker.mjs";

let done = false;
export function setupMapLibre() {
  if (done) return;
  setWorkerUrl(MAPLIBRE_WORKER_URL);
  done = true;
}
