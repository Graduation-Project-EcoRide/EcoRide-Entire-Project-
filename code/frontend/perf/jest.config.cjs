// Jest config for the performance measurements ONLY (`npm run perf`).
// It reuses the app's Jest settings (preset, module mapping) but matches only perf/**/*.perf.tsx, so these
// files never run in `npm test` or `npm run test:smoke`, and they are not part of the app bundle.
const path = require("path");
const base = require("../package.json").jest;

module.exports = {
  ...base,
  rootDir: path.resolve(__dirname, ".."),
  testMatch: ["<rootDir>/perf/**/*.perf.tsx"],
  setupFiles: [...(base.setupFiles || []), "<rootDir>/perf/setup-hook.cjs"],
  maxWorkers: 1,
  testTimeout: 600000,
};
