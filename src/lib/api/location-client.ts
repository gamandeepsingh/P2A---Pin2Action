import type { GeoPoint } from "@/lib/geo/bengaluru";

/** Shape returned by every /api/location/* endpoint (mirrors server LocateResult). */
export type LocationResult =
  | {
      in_bounds: true;
      point: GeoPoint;
      ward: {
        ward_id: string;
        ward_name: string;
        ward_name_kn?: string;
        corporation: string;
        match: "exact" | "nearest";
      };
      formatted_address: string | null;
    }
  | { in_bounds: false; message: string };

export type LocatedValue = Extract<LocationResult, { in_bounds: true }>;

export interface Suggestion {
  place_id: string;
  primary: string;
  secondary: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function handle<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      body?.error?.message ?? "Something went wrong. Please try again.",
      body?.error?.code ?? "error",
      res.status,
    );
  }
  return body as T;
}

export const locationApi = {
  reverse: (lng: number, lat: number, signal?: AbortSignal) =>
    fetch(`/api/location/reverse?lng=${lng}&lat=${lat}`, { signal }).then(handle<LocationResult>),

  resolveLink: (url: string) =>
    fetch("/api/location/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    }).then(handle<LocationResult>),

  search: (q: string, session: string, signal?: AbortSignal) =>
    fetch(`/api/location/search?q=${encodeURIComponent(q)}&session=${session}`, { signal }).then(
      handle<{ suggestions: Suggestion[] }>,
    ),

  place: (id: string, session: string) =>
    fetch(`/api/location/place?id=${encodeURIComponent(id)}&session=${session}`).then(handle<LocationResult>),
};
