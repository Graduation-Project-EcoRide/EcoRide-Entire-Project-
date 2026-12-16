// The only Node-style global the app uses: Expo inlines `process.env.EXPO_PUBLIC_*` at build time (DI-30).
// Declared here instead of loading all of @types/node, so Node-only names do not type-check in app code.
declare const process: { env: { EXPO_PUBLIC_API_BASE_URL?: string; EXPO_PUBLIC_MAP_TILES_URL?: string } };
