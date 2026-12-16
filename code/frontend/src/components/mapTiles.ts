import { serverOrigin } from "../api/client";

/**
 * The map tiles (D6): OpenStreetMap tiles through the backend's tile proxy (`GET /api/v1/geo/tiles/{z}/{x}/{y}.png`, F53), with the
 * credit drawn under the map. tile.openstreetmap.org refuses an app that cannot name itself in a User-Agent (DI-37), so the backend
 * fetches the tiles with one and caches them. `EXPO_PUBLIC_MAP_TILES_URL` points the app at another tile server without a code change.
 * Read at render time: the server's address is set at start-up (and by the tests). Used by RideMap and the LocationPicker.
 */
export const tilesUrl = () => process.env.EXPO_PUBLIC_MAP_TILES_URL ?? `${serverOrigin()}/api/v1/geo/tiles/{z}/{x}/{y}.png`;

/** The middle of Jordan, shown when there is nothing to draw yet. */
export const JORDAN = { latitude: 31.4, longitude: 36.4, latitudeDelta: 4.5, longitudeDelta: 4.5 };
