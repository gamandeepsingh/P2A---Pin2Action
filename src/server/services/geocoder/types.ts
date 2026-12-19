export interface PlaceSuggestion {
  place_id: string;
  primary: string;
  secondary: string;
}

export interface GeoResult {
  lng: number;
  lat: number;
  formatted_address: string;
}

export interface Geocoder {
  autocomplete(input: string, sessionToken: string): Promise<PlaceSuggestion[]>;
  placeDetails(placeId: string, sessionToken: string): Promise<GeoResult | null>;
  reverse(lng: number, lat: number): Promise<string | null>;
  geocode(text: string): Promise<GeoResult | null>;
}

export class GeocoderError extends Error {
  constructor(
    message: string,
    readonly status: string,
  ) {
    super(message);
    this.name = "GeocoderError";
  }
}
