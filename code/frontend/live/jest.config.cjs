// Jest config for the LIVE tests only (`npm run test:live`; docs/INTEGRATION_ROADMAP.md, Part D).
// They run the app's own API layer (src/api) against the real backend: each file starts the backend's end-to-end stack
// (code/backend/tests/helpers/e2e.js) on ecoride_test, with its fake clock, captured one-time codes and fake maps.
// Needs MySQL running and code/backend installed. Never part of `npm test`.
const path = require("path");

module.exports = {
  preset: "jest-expo/node",
  rootDir: path.resolve(__dirname, ".."),
  testMatch: ["<rootDir>/live/**/*.test.ts"],
  testEnvironment: "node",
  // Native Expo modules cannot run in Node: they are replaced by stubs.
  moduleNameMapper: { "^expo-file-system$": "<rootDir>/live/stubs/expo-file-system.js" },
  // The backend's files are plain Node (CommonJS): run them as they are.
  transformIgnorePatterns: ["/node_modules/", "/backend/"],
  // Every file shares ecoride_test, like the backend's own tests.
  maxWorkers: 1,
  testTimeout: 60000,
};
