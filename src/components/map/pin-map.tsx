"use client";

import { Map as MapLibreMap, Marker, NavigationControl, type MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { BENGALURU_BBOX, type LngLat } from "@/lib/geo/bengaluru";
import { setupMapLibre } from "./maplibre-setup";
import { MAP_STYLES } from "./map-styles";

setupMapLibre();

export interface PinMapProps {
  value: LngLat;
  onPinMoved: (p: LngLat) => void;
  className?: string;
}

/** MapLibre map with one draggable pin. Tapping the map moves the pin too. */
export default function PinMap({ value, onPinMoved, className }: PinMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const onMoved = useRef(onPinMoved);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    onMoved.current = onPinMoved;
  }, [onPinMoved]);

  // create once
  useEffect(() => {
    if (!container.current) return;
    const b = BENGALURU_BBOX;
    const m = new MapLibreMap({
      container: container.current,
      style: resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light,
      center: value,
      zoom: 16,
      maxBounds: [
        [b.minLng - 0.15, b.minLat - 0.15],
        [b.maxLng + 0.15, b.maxLat + 0.15],
      ],
      attributionControl: { compact: true },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");

    const el = document.createElement("div");
    el.setAttribute("aria-label", "Issue location pin — drag to adjust");
    el.className = "p2a-pin";
    el.innerHTML = `<svg viewBox="290 20 1290 1640" width="34" height="43" aria-hidden="true"><path fill="#1D9BF0" stroke="#fff" stroke-width="40" d="M818 1640C700 1490 307 1000 307 750a511 511 0 0 1 1022 0c0 250-393 740-511 890z"/><circle cx="818" cy="750" r="300" fill="#fff"/></svg>`;
    const mk = new Marker({ element: el, draggable: true, anchor: "bottom" }).setLngLat(value).addTo(m);
    mk.on("dragend", () => {
      const { lng, lat } = mk.getLngLat();
      onMoved.current([lng, lat]);
    });
    m.on("click", (e: MapMouseEvent) => {
      mk.setLngLat(e.lngLat);
      onMoved.current([e.lngLat.lng, e.lngLat.lat]);
    });

    map.current = m;
    marker.current = mk;
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- map is created once; value/theme sync below
  }, []);

  // external value changes (GPS / search / link) → move pin + fly
  useEffect(() => {
    const mk = marker.current;
    const m = map.current;
    if (!mk || !m) return;
    const cur = mk.getLngLat();
    if (Math.abs(cur.lng - value[0]) > 1e-7 || Math.abs(cur.lat - value[1]) > 1e-7) {
      mk.setLngLat(value);
      m.flyTo({ center: value, zoom: Math.max(m.getZoom(), 16), essential: true });
    }
  }, [value]);

  // theme switch
  useEffect(() => {
    map.current?.setStyle(resolvedTheme === "dark" ? MAP_STYLES.dark : MAP_STYLES.light);
  }, [resolvedTheme]);

  return <div ref={container} className={className} data-testid="pin-map" />;
}
