// Backend phase B2 (and every later phase): the API documentation matches the code (backend roadmap Part C11).
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { makeApp } = require('../helpers/api');
const registry = require('../../src/routes/registry');
const ERROR_CODES = require('../../src/lib/errorCodes');

const BACKEND = path.resolve(__dirname, '..', '..');
const spec = YAML.parse(fs.readFileSync(path.join(BACKEND, 'docs', 'openapi.yaml'), 'utf8'));
const socketDoc = fs.readFileSync(path.join(BACKEND, 'docs', 'socket-events.md'), 'utf8');
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const PUBLIC = new Set([
  'GET /api/v1/health', 'POST /api/v1/admin/auth/login',
  'POST /api/v1/auth/register', 'POST /api/v1/auth/register/verify', 'POST /api/v1/auth/otp/resend', 'POST /api/v1/auth/login',
  'POST /api/v1/auth/login/unlock', 'POST /api/v1/auth/password/forgot', 'POST /api/v1/auth/password/reset',
  'GET /api/v1/geo/tiles/{z}/{x}/{y}.png',
]); // public endpoints: no token needed

let ctx;
beforeAll(async () => { ctx = await makeApp(); }); // building the app registers every route
afterAll(async () => { await ctx.close(); });

const operations = () => {
  const ops = [];
  for (const [p, item] of Object.entries(spec.paths || {})) {
    for (const m of METHODS) if (item[m]) ops.push({ key: `${m.toUpperCase()} ${p}`, op: item[m] });
  }
  return ops;
};
const toOpenApiPath = p => p.replace(/:(\w+)/g, '{$1}');

test('openapi.yaml parses and is OpenAPI 3.1.0', () => {
  expect(spec.openapi).toBe('3.1.0');
  expect(spec.info.title).toBe('EcoRide API');
});

test('every registered route is documented, and every documented operation is registered', () => {
  const registered = registry.list().map(r => `${r.method} ${toOpenApiPath(r.path)}`).sort();
  const documented = operations().map(o => o.key).sort();
  expect(registered.length).toBeGreaterThan(0);
  expect(documented).toEqual(registered);
});

test('every operation has a unique operationId, tags and responses; non-public ones declare security', () => {
  const ids = new Set();
  for (const { key, op } of operations()) {
    expect({ key, operationId: typeof op.operationId }).toEqual({ key, operationId: 'string' });
    expect(ids.has(op.operationId)).toBe(false);
    ids.add(op.operationId);
    expect({ key, tags: Array.isArray(op.tags) && op.tags.length > 0 }).toEqual({ key, tags: true });
    expect({ key, responses: Object.keys(op.responses || {}).length > 0 }).toEqual({ key, responses: true });
    if (!PUBLIC.has(key)) expect({ key, security: Array.isArray(op.security) && op.security.length > 0 }).toEqual({ key, security: true });
  }
});

test('every error code is in components.schemas.ErrorCode.enum, and nothing else is', () => {
  expect([...spec.components.schemas.ErrorCode.enum].sort()).toEqual(Object.keys(ERROR_CODES).sort());
});

test('every socket event and notification type is documented in socket-events.md', () => {
  const eventsFile = path.join(BACKEND, 'src', 'sockets', 'events.js');
  const catalogFile = path.join(BACKEND, 'src', 'notifications', 'catalog.js');
  const names = [];
  if (fs.existsSync(eventsFile)) names.push(...Object.values(require(eventsFile)).filter(v => typeof v === 'string'));
  if (fs.existsSync(catalogFile)) names.push(...Object.keys(require(catalogFile).TYPES));
  for (const n of names) expect({ name: n, documented: socketDoc.includes(`\`${n}\``) }).toEqual({ name: n, documented: true });
});
