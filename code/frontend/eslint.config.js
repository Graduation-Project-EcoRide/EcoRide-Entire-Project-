// Shared ESLint config (NFR05). Expo's own rules for React, React Hooks, TypeScript and imports,
// plus one rule of ours: no console output (see docs/REFACTORING_HISTORY.md, section 2).
// Scope: App.tsx and src/ (the `lint` script passes them). Tests and perf/ are not linted, and
// there is no Prettier on purpose: formatting rules would rewrite every file.
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["node_modules/*", "dist/*", ".expo/*", "perf/out/*"],
  },
  {
    rules: {
      "no-console": "error",
    },
  },
]);
