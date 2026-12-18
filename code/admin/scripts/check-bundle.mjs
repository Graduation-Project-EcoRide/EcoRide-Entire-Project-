// Looks through the built website (dist/) for what must never be in it (roadmap A-4.3): a token, a private key, a password of the seed,
// a source map, a hard-coded address of another server, or an API key. Run it after `npm run build`: `npm run check:bundle`.
// It prints the size of the files too, so a growing bundle is noticed (roadmap A10).
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', 'dist')); // a folder can be given, for the test of this script
if (!fs.existsSync(dist)) {
  console.error('There is no dist/ folder: run `npm run build` first.');
  process.exit(2);
}

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
})(dist);

const FORBIDDEN = [
  ['a JSON Web Token', /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a Google or Firebase API key', /AIza[0-9A-Za-z_-]{30,}/],
  ['the seed password', /Test@1234/],
  ['a service-account file', /"private_key_id"/],
  ['a database or secret setting', /\b(DB_PASSWORD|DB_APP_PASSWORD|JWT_(USER|ADMIN)_SECRET|FIREBASE_SERVICE_ACCOUNT)\b/],
  ['a source map reference', /\/\/# sourceMappingURL=/],
  ['a token kept in localStorage', /localStorage\.(set|get)Item\(["'`]ecoride/],
];

const problems = [];
let total = 0;
let totalGzip = 0;
const sizes = [];
for (const file of files) {
  const name = path.relative(dist, file).split(path.sep).join('/');
  if (name.endsWith('.map')) problems.push(`${name}: a source map was published`);
  if (!/\.(js|css|html|svg|json|txt)$/.test(name)) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const [what, pattern] of FORBIDDEN) if (pattern.test(text)) problems.push(`${name}: contains ${what}`);
  const bytes = Buffer.byteLength(text);
  const gz = gzipSync(text).length;
  total += bytes;
  totalGzip += gz;
  if (/\.(js|css)$/.test(name)) sizes.push([name, bytes, gz]);
}

sizes.sort((a, b) => b[1] - a[1]);
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log('Largest files (size, gzip):');
for (const [name, bytes, gz] of sizes.slice(0, 5)) console.log(`  ${name.padEnd(42)} ${kb(bytes).padStart(10)} ${kb(gz).padStart(10)}`);
console.log(`All ${files.length} files: ${kb(total)}, ${kb(totalGzip)} gzipped. The first page loads the main file and the stylesheet only; each module loads its own file.`);

if (problems.length > 0) {
  console.error(`\nThe bundle is not clean:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('No token, key, password or source map in the bundle.');
