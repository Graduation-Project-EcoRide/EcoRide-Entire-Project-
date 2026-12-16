/** Addresses and routes (backend phase B13, UC-13): Nominatim search and reverse geocoding, OSRM routes. All inside Jordan. */
import { apiRequest } from "./client";
import type { components } from "./generated/schema";

/** A place the user chose: its address text and its point (`lng` first, as the backend and the map expect). */
export type Place = components["schemas"]["Place"];

/** A route between 2 to 7 points: the road geometry as `[lng, lat]` pairs, the distance and the minutes. */
export type RoutePreview = { coordinates: [number, number][]; distanceKm: number; durationMin: number };

export async function searchPlaces(query: string, language: "en" | "ar"): Promise<Place[]> {
  return (await apiRequest("get", "/geo/search", { query: { q: query, lang: language } })).data;
}

/** The address at a point (the phone's own position, a point on the map). */
export async function addressAt(point: { lng: number; lat: number }, language: "en" | "ar"): Promise<string> {
  return (await apiRequest("get", "/geo/reverse", { query: { lng: point.lng, lat: point.lat, lang: language } })).data.address;
}

export async function previewRoute(points: { lng: number; lat: number }[]): Promise<RoutePreview> {
  const data = (await apiRequest("post", "/geo/route", { body: { points: points.map(({ lng, lat }) => ({ lng, lat })) } })).data;
  return { coordinates: data.coordinates as [number, number][], distanceKm: data.distanceKm, durationMin: data.durationMin };
}
