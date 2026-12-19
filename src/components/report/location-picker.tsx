"use client";

import dynamic from "next/dynamic";
import { CrosshairIcon, LinkIcon, Loader2Icon, MapPinIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { locationApi, type LocatedValue, type LocationResult, type Suggestion } from "@/lib/api/location-client";
import type { LngLat } from "@/lib/geo/bengaluru";

const PinMap = dynamic(() => import("@/components/map/pin-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full rounded-2xl" />,
});

export interface LocationPickerProps {
  onChange: (value: LocatedValue | null) => void;
}

type Status = { kind: "idle" } | { kind: "loading"; label: string } | { kind: "error"; message: string };

const newSession = () => crypto.randomUUID();

export function LocationPicker({ onChange }: LocationPickerProps) {
  const [pin, setPin] = useState<LngLat | null>(null);
  const [located, setLocated] = useState<LocatedValue | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const reverseAbort = useRef<AbortController | null>(null);

  const apply = useCallback(
    (result: LocationResult, fallbackPin?: LngLat) => {
      if (result.in_bounds) {
        setPin(result.point.coordinates);
        setLocated(result);
        setStatus({ kind: "idle" });
        onChange(result);
      } else {
        if (fallbackPin) setPin(fallbackPin);
        setLocated(null);
        setStatus({ kind: "error", message: result.message });
        onChange(null);
      }
    },
    [onChange],
  );

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatus({ kind: "error", message: err instanceof Error ? err.message : "Something went wrong." });
      setLocated(null);
      onChange(null);
    },
    [onChange],
  );

  const locateAt = useCallback(
    async (p: LngLat, label = "Finding your ward…") => {
      setPin(p);
      setStatus({ kind: "loading", label });
      reverseAbort.current?.abort();
      const ctrl = new AbortController();
      reverseAbort.current = ctrl;
      try {
        apply(await locationApi.reverse(p[0], p[1], ctrl.signal), p);
      } catch (e) {
        fail(e);
      }
    },
    [apply, fail],
  );

  // ---- GPS
  const useGps = () => {
    if (!("geolocation" in navigator)) {
      setStatus({ kind: "error", message: "Your browser can't share location. Paste a map link or search instead." });
      return;
    }
    setStatus({ kind: "loading", label: "Getting your location…" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAccuracy(Math.round(pos.coords.accuracy));
        void locateAt([pos.coords.longitude, pos.coords.latitude]);
      },
      (err) =>
        setStatus({
          kind: "error",
          message:
            err.code === err.PERMISSION_DENIED
              ? "Location permission was denied. Allow it in your browser, or paste a map link / search instead."
              : "Couldn't get your location. Try again, or paste a map link / search instead.",
        }),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  };

  // ---- Link
  const [link, setLink] = useState("");
  const submitLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setStatus({ kind: "loading", label: "Reading map link…" });
    setAccuracy(null);
    try {
      apply(await locationApi.resolveLink(link.trim()));
    } catch (err) {
      fail(err);
    }
  };

  // ---- Search
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  // Created lazily: random values must not be generated during render (cacheComponents prerender).
  const session = useRef<string | null>(null);
  const sessionToken = () => (session.current ??= newSession());
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      locationApi
        .search(q, sessionToken(), ctrl.signal)
        .then((r) => setSuggestions(r.suggestions))
        .catch((err) => {
          if (!(err instanceof DOMException && err.name === "AbortError")) setSuggestions([]);
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const pickSuggestion = async (s: Suggestion) => {
    setQuery(s.primary);
    setSuggestions([]);
    setAccuracy(null);
    setStatus({ kind: "loading", label: "Locating place…" });
    try {
      apply(await locationApi.place(s.place_id, sessionToken()));
    } catch (err) {
      fail(err);
    } finally {
      session.current = null; // a Places session ends with a details call
    }
  };

  return (
    <div className="space-y-4">
      <Tabs defaultValue="gps">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="gps">
            <CrosshairIcon className="size-4" /> GPS
          </TabsTrigger>
          <TabsTrigger value="link">
            <LinkIcon className="size-4" /> Map link
          </TabsTrigger>
          <TabsTrigger value="search">
            <SearchIcon className="size-4" /> Search
          </TabsTrigger>
        </TabsList>

        <TabsContent value="gps" className="pt-3">
          <Button type="button" onClick={useGps} className="w-full" size="lg">
            <CrosshairIcon /> Use my current location
          </Button>
        </TabsContent>

        <TabsContent value="link" className="pt-3">
          <form onSubmit={submitLink} className="flex gap-2">
            <Input
              aria-label="Google Maps link"
              placeholder="Paste a Google Maps link (maps.app.goo.gl/…)"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              inputMode="url"
            />
            <Button type="submit" disabled={!link.trim()}>
              Use link
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="search" className="pt-3">
          <div className="relative">
            <Input
              aria-label="Search a place in Bengaluru"
              placeholder="Search a road, landmark or area in Bengaluru"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim().length < 2) setSuggestions([]);
              }}
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls="place-suggestions"
              aria-autocomplete="list"
            />
            {suggestions.length > 0 && (
              <ul
                id="place-suggestions"
                role="listbox"
                className="bg-popover absolute z-20 mt-1 w-full overflow-hidden rounded-2xl border shadow-md"
              >
                {suggestions.map((s) => (
                  <li key={s.place_id} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onClick={() => pickSuggestion(s)}
                      className="hover:bg-accent flex w-full flex-col items-start px-4 py-2 text-left"
                    >
                      <span className="font-semibold">{s.primary}</span>
                      <span className="text-muted-foreground text-xs">{s.secondary}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {status.kind === "loading" && (
        <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2Icon className="size-4 animate-spin" /> {status.label}
        </p>
      )}

      {status.kind === "error" && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertDescription>{status.message}</AlertDescription>
        </Alert>
      )}

      {pin && (
        <div className="space-y-2">
          <PinMap
            value={pin}
            onPinMoved={(p) => void locateAt(p, "Updating location…")}
            className="h-64 w-full overflow-hidden rounded-2xl border"
          />
          <p className="text-muted-foreground text-xs">
            {accuracy !== null ? `GPS accuracy ±${accuracy} m. ` : ""}Drag the pin or tap the map to fine-tune.
          </p>
        </div>
      )}

      {located && (
        <div className="bg-card flex items-start gap-3 rounded-2xl border p-3" data-testid="located-card">
          <MapPinIcon className="text-primary mt-0.5 size-5 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold">{located.formatted_address ?? "Pinned location"}</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="secondary">Ward: {located.ward.ward_name}</Badge>
              <Badge variant="outline">{located.ward.corporation} City Corporation</Badge>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
