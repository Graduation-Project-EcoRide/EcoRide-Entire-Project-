// Prints the size of an Android export: the JS bundle and the assets (fonts), from the export's metadata.json.
//   npx expo export --platform android --output-dir <dir>
//   node perf/export-size.cjs <dir>
// Measurement only. Exact byte counts: this is the one size number that does not depend on a device.
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node perf/export-size.cjs <export dir>");
  process.exit(1);
}
const meta = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json"), "utf8"));
const android = meta.fileMetadata.android;
const bundleBytes = fs.statSync(path.join(dir, android.bundle)).size;
const assets = android.assets.map((a) => ({ ext: a.ext, bytes: fs.statSync(path.join(dir, a.path)).size }));
const assetBytes = assets.reduce((s, a) => s + a.bytes, 0);
const mb = (n) => (n / 1048576).toFixed(2);
const result = {
  bundleBytes,
  assetFiles: assets.length,
  assetBytes,
  totalBytes: bundleBytes + assetBytes,
  largestAssetsKB: assets.map((a) => Math.round(a.bytes / 1024)).sort((a, b) => b - a).slice(0, 5),
};
console.log(`JS bundle:  ${mb(bundleBytes)} MB (${bundleBytes} bytes)`);
console.log(`assets:     ${assets.length} files, ${mb(assetBytes)} MB (${assetBytes} bytes)`);
console.log(`total:      ${mb(result.totalBytes)} MB`);
console.log(`largest assets (KB): ${result.largestAssetsKB.join(", ")}`);
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(result, null, 2));
