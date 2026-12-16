/**
 * Updates the UI parity golden file ON PURPOSE and shows exactly what changed.
 *
 *   npm run test:parity:update
 *
 * Rules (Amr's): the golden file never changes silently. After running this,
 * review the printed list (and `git diff __tests__/smoke/L_ui_parity.golden.json`),
 * send Amr the list of changed screens/languages, and do not commit the golden
 * file until Amr approves.
 *
 * Works the same in PowerShell, cmd and bash (no shell-specific env syntax).
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..", "..");
const goldenPath = path.join(root, "__tests__", "smoke", "L_ui_parity.golden.json");
const readGolden = () => (fs.existsSync(goldenPath) ? JSON.parse(fs.readFileSync(goldenPath, "utf8")) : {});

const before = readGolden();
// Launch Jest directly through Node (no shell), so it behaves the same everywhere.
const run = spawnSync(process.execPath, [require.resolve("jest/bin/jest"), "__tests__/smoke/L_ui_parity", "--maxWorkers=1"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, PARITY_UPDATE: "1" },
});
if (run.status !== 0) {
  console.error("\nThe parity run failed; the golden file was NOT trusted. Fix the failure and run again.");
  process.exit(run.status || 1);
}
const after = readGolden();

const changed = Object.keys(after).filter((k) => k in before && before[k] !== after[k]);
const added = Object.keys(after).filter((k) => !(k in before));
const removed = Object.keys(before).filter((k) => !(k in after));
const fmt = (k) => `  ${k.split("|")[0]} [${k.split("|")[1]}]`;

console.log("\n================ PARITY GOLDEN UPDATE SUMMARY ================");
console.log(`entries before: ${Object.keys(before).length}, after: ${Object.keys(after).length}`);
console.log(`CHANGED (${changed.length}):` + (changed.length ? "\n" + changed.map(fmt).join("\n") : " none"));
console.log(`ADDED (${added.length}):` + (added.length ? "\n" + added.map(fmt).join("\n") : " none"));
console.log(`REMOVED (${removed.length}):` + (removed.length ? "\n" + removed.map(fmt).join("\n") : " none"));
if (changed.length + added.length + removed.length === 0) {
  console.log("\nNo difference: the golden file is unchanged.");
} else {
  console.log("\nSend this list to Amr. Do NOT commit the golden file until Amr approves.");
}
