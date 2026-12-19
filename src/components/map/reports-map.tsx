"use client";

import { Map as MapLibreMap, NavigationControl, Popup, type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { fetchPins, fetchReport, type MapFilters } from "@/lib/api/map-client";
import { BENGALURU_BBOX, BENGALURU_CENTER } from "@/lib/geo/bengaluru";
import { ISSUE_LABELS, isIssueType } from "@/lib/issue-types";
import type { PinCollection } from "@/lib/map-api";
import { MAP_STYLES } from "./map-styles";
import { setupMapLibre } from "./maplibre-setup";
import { STATUS_COLORS } from "./status-colors";

setupMapLibre();

const SOURCE = "reports";
const EMPTY: PinCollection = { type: "FeatureCollection", features: [], next_cursor: null };

export interface ReportsMapProps {
  filters: MapFilters;
  onPins?: (count: number) => void;
  onError?: (message: string | null) => void;
}

/** Public map: clustered pins coloured by status; click a pin for a details popup. */
export default function ReportsMap({ filters, onPins, onError }: ReportsMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const filtersRef = useRef(filters);
  const callbacks = useRef({ onPins, onError });
  const reload = useRef<() => void>(() => {});
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    callbacks.current = { onPins, onError };
  }, [onPins, onError]);

  useEffect(() => {
    if (!container.current) return;
    const b = BENGALURU_BBOX;
    const m = new MapLibreMap({
      container: container.current,
      style: resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light,
      center: BENGALURU_CENTER,
      zoom: 10.5,
      maxBounds: [
        [b.minLng - 0.3, b.minLat - 0.3],
        [b.maxLng + 0.3, b.maxLat + 0.3],
      ],
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    map.current = m;

    let ctrl: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        ctrl?.abort();
        ctrl = new AbortController();
        const bounds = m.getBounds();
        try {
          const features = await fetchPins(
            [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
            filtersRef.current,
            ctrl.signal,
          );
          (m.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({ ...EMPTY, features });
          callbacks.current.onPins?.(features.length);
          callbacks.current.onError?.(null);
        } catch (err) {
          if ((err as Error).name !== "AbortError") callbacks.current.onError?.("Couldn't load reports for this area.");
        }
      }, 250);
    };
    reload.current = load;

    // (Re)add our layers whenever a style loads (first load and theme switches).
    const addLayers = () => {
      if (m.getSource(SOURCE)) return;
      m.addSource(SOURCE, { type: "geojson", data: EMPTY, cluster: true, clusterRadius: 45, clusterMaxZoom: 15 });
      m.addLayer({
        id: "clusters",
        type: "circle",
        source: SOURCE,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#1D9BF0",
          "circle-opacity": 0.85,
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 22, 50, 28],
        },
      });
      m.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: SOURCE,
        filter: ["has", "point_count"],
        layout: { "text-field": "{point_count_abbreviated}", "text-size": 12, "text-font": ["Noto Sans Bold"] },
        paint: { "text-color": "#fff" },
      });
      m.addLayer({
        id: "pins",
        type: "circle",
        source: SOURCE,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": [
            "match",
            ["get", "status"],
            "escalated",
            STATUS_COLORS.escalated,
            "resolved",
            STATUS_COLORS.resolved,
            STATUS_COLORS.open,
          ],
          "circle-radius": ["interpolate", ["linear"], ["get", "count"], 1, 7, 10, 12],
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 2,
        },
      });
      load();
    };
    m.on("style.load", addLayers);
    m.on("moveend", load);

    m.on("click", "clusters", async (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      const zoom = await (m.getSource(SOURCE) as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id);
      m.easeTo({ center: (f.geometry as unknown as { coordinates: [number, number] }).coordinates, zoom });
    });
    m.on("click", "pins", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      const coords = (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
      const popup = new Popup({ offset: 12, maxWidth: "280px" })
        .setLngLat(coords)
        .setDOMContent(popupLoading())
        .addTo(m);
      void fetchReport(String(f.properties.id))
        .then((r) => popup.setDOMContent(popupContent(r)))
        .catch(() => popup.setDOMContent(textNode("Couldn't load this report.")));
    });
    for (const layer of ["clusters", "pins"]) {
      m.on("mouseenter", layer, () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", layer, () => (m.getCanvas().style.cursor = ""));
    }

    return () => {
      clearTimeout(timer);
      ctrl?.abort();
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; theme + filters sync below
  }, []);

  useEffect(() => {
    filtersRef.current = filters;
    reload.current();
  }, [filters]);

  useEffect(() => {
    map.current?.setStyle(resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light);
  }, [resolvedTheme]);

  return (
    <div
      ref={container}
      className="h-[60vh] min-h-80 w-full overflow-hidden rounded-2xl border"
      data-testid="reports-map"
    />
  );
}

// Popups are built with DOM APIs (textContent), never HTML strings, so report text can't inject markup.
function textNode(s: string) {
  const p = document.createElement("p");
  p.textContent = s;
  return p;
}

function popupLoading() {
  return textNode("Loading…");
}

function popupContent(r: Awaited<ReturnType<typeof fetchReport>>) {
  const root = document.createElement("div");
  root.className = "p2a-popup space-y-1.5 text-sm text-neutral-900";
  root.dataset.testid = "map-popup";
  const media = r.media[0];
  if (media) {
    const img = document.createElement("img");
    img.src = media.type === "video" ? (media.thumb ?? "") : media.url;
    img.alt = "";
    img.className = "aspect-video w-full rounded-md object-cover bg-neutral-200";
    if (img.src) root.append(img);
  }
  const title = document.createElement("p");
  title.className = "font-bold";
  title.textContent = r.issue_type && isIssueType(r.issue_type) ? ISSUE_LABELS[r.issue_type] : "Civic issue";
  root.append(title);
  if (r.summary_en) root.append(textNode(r.summary_en));
  root.append(
    textNode(`${r.confirmation_count} ${r.confirmation_count === 1 ? "report" : "reports"} · ${r.ward_name ?? ""}`),
  );
  const links = document.createElement("p");
  links.className = "flex gap-3";
  const details = document.createElement("a");
  details.href = `/report/${r.id}`;
  details.textContent = "Details";
  details.className = "font-semibold text-[#1D9BF0] underline";
  links.append(details);
  if (r.x_tweet_id && !r.x_tweet_id.startsWith("dryrun-")) {
    const x = document.createElement("a");
    x.href = `https://x.com/i/web/status/${encodeURIComponent(r.x_tweet_id)}`;
    x.target = "_blank";
    x.rel = "noreferrer";
    x.textContent = "View on X";
    x.className = "font-semibold text-[#1D9BF0] underline";
    links.append(x);
  }
  root.append(links);
  return root;
}
