// Backend phase B28: the documentation is complete for the frontend (NFR05 and the documentation check). Every OpenAPI operation has a request example (when it
// has a body) and a response example (when it answers with JSON), and every example fits its own schema; the README documents every environment key and every
// npm script; the load-test script cannot touch the real database; the coverage rules are enforced.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadSpec } = require('../../src/app');

const BACKEND = path.resolve(__dirname, '..', '..');
const ROOT = path.resolve(BACKEND, '..', '..');
const spec = loadSpec();
const readme = fs.readFileSync(path.join(BACKEND, 'README.md'), 'utf8');
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

const resolveRef = ref => ref.replace('#/', '').split('/').reduce((o, k) => o[k], spec);
const media = content => Object.entries(content || {});
const isJson = mt => /json/.test(mt);
const hasExample = m => m && (m.example !== undefined || (m.examples && Object.keys(m.examples).length > 0));
const examplesOf = m => (m.example !== undefined ? [m.example] : Object.values(m.examples || {}).map(e => e.value));

function operations() {
  const out = [];
  for (const [p, item] of Object.entries(spec.paths)) for (const method of METHODS) if (item[method]) out.push({ label: `${method.toUpperCase()} ${p}`, op: item[method] });
  return out;
}
const successResponses = op => Object.entries(op.responses).filter(([code]) => code.startsWith('2')).map(([code, r]) => [code, r.$ref ? resolveRef(r.$ref) : r]);

// A small validator for the part of JSON Schema the spec uses: $ref, allOf, oneOf, anyOf, type (also a list with null), enum, const, required, properties,
// additionalProperties false, items, formats date and date-time, and the length and range limits. Returns a list of problems (empty = fits).
function problems(schema, value, at = '$') {
  if (!schema) return [];
  if (schema.$ref) return problems(resolveRef(schema.$ref), value, at);
  if (schema.allOf) return schema.allOf.flatMap(s => problems(s, value, at));
  if (schema.oneOf || schema.anyOf) {
    const options = schema.oneOf || schema.anyOf;
    return options.some(s => problems(s, value, at).length === 0) ? [] : [`${at}: fits none of the ${options.length} options`];
  }
  const types = [].concat(schema.type || []);
  if (value === null) return types.includes('null') || schema.nullable ? [] : [`${at}: null is not allowed`];
  const kind = Array.isArray(value) ? 'array' : typeof value;
  const ok = !types.length || types.some(t => t === kind || (t === 'integer' && Number.isInteger(value)) || (t === 'number' && kind === 'number'));
  if (!ok) return [`${at}: expected ${types.join(' or ')}, got ${kind}`];
  const out = [];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  if (schema.const !== undefined && value !== schema.const) out.push(`${at}: expected ${JSON.stringify(schema.const)}`);
  if (kind === 'string') {
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) out.push(`${at}: not a date-time`);
    if (schema.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) out.push(`${at}: not a date`);
    if (schema.minLength !== undefined && Array.from(value).length < schema.minLength) out.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && Array.from(value).length > schema.maxLength) out.push(`${at}: longer than ${schema.maxLength}`);
  }
  if ((kind === 'number') && ((schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum))) out.push(`${at}: out of range`);
  if (kind === 'array') {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${at}: more than ${schema.maxItems} items`);
    value.forEach((v, i) => out.push(...problems(schema.items, v, `${at}[${i}]`)));
  }
  if (kind === 'object') {
    for (const key of schema.required || []) if (!(key in value)) out.push(`${at}: missing "${key}"`);
    for (const [key, v] of Object.entries(value)) {
      if (schema.properties && schema.properties[key]) out.push(...problems(schema.properties[key], v, `${at}.${key}`));
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected "${key}"`);
    }
  }
  return out;
}

describe('the OpenAPI examples', () => {
  const ops = operations();

  test('there are operations to check (so this test cannot pass by checking nothing)', () => {
    expect(ops.length).toBeGreaterThan(100);
  });

  test('every operation with a request body has a request example', () => {
    const missing = ops.filter(({ op }) => op.requestBody && media(op.requestBody.content).length && !media(op.requestBody.content).some(([, m]) => hasExample(m))).map(o => o.label);
    expect(missing).toEqual([]);
  });

  test('every operation that answers with JSON has a response example (file downloads are exempt)', () => {
    const missing = ops.filter(({ op }) => {
      const json = successResponses(op).filter(([, r]) => media(r.content).some(([mt]) => isJson(mt)));
      return json.length > 0 && !json.some(([, r]) => media(r.content).some(([mt, m]) => isJson(mt) && hasExample(m)));
    }).map(o => o.label);
    expect(missing).toEqual([]);
  });

  test('every example fits its schema (types, required fields, enums, formats, no unknown fields where they are forbidden)', () => {
    const bad = [];
    const check = (label, m) => {
      for (const example of examplesOf(m)) for (const problem of problems(m.schema, example)) bad.push(`${label}: ${problem}`);
    };
    for (const { label, op } of ops) {
      for (const [mt, m] of media(op.requestBody && op.requestBody.content)) if (isJson(mt) && hasExample(m)) check(`${label} request`, m);
      for (const [code, r] of Object.entries(op.responses)) {
        const res = r.$ref ? resolveRef(r.$ref) : r;
        for (const [mt, m] of media(res.content)) if (isJson(mt) && hasExample(m)) check(`${label} ${code}`, m);
      }
    }
    expect(bad).toEqual([]);
  });

  test('the validator really rejects a wrong example (a check that cannot fail checks nothing)', () => {
    const schema = { type: 'object', required: ['id', 'status'], properties: { id: { type: 'integer' }, status: { type: 'string', enum: ['open', 'closed'] }, at: { type: 'string', format: 'date-time' } }, additionalProperties: false };
    expect(problems(schema, { id: 1, status: 'open', at: '2026-12-01T10:00:00.000Z' })).toEqual([]);
    expect(problems(schema, { id: '1', status: 'open' })).toHaveLength(1);
    expect(problems(schema, { id: 1 })).toEqual(['$: missing "status"']);
    expect(problems(schema, { id: 1, status: 'lost' })).toHaveLength(1);
    expect(problems(schema, { id: 1, status: 'open', extra: true })).toHaveLength(1);
    expect(problems(schema, { id: 1, status: 'open', at: 'yesterday' })).toEqual(['$.at: not a date-time']);
    expect(problems({ type: ['string', 'null'] }, null)).toEqual([]);
    expect(problems({ type: 'string' }, null)).toHaveLength(1);
  });
});

describe('the README', () => {
  test('documents every key of .env.example', () => {
    const keys = [...fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map(m => m[1]);
    expect(keys.length).toBeGreaterThan(15);
    expect(keys.filter(k => !readme.includes(k))).toEqual([]);
  });

  test('documents every npm script', () => {
    const scripts = Object.keys(JSON.parse(fs.readFileSync(path.join(BACKEND, 'package.json'), 'utf8')).scripts);
    const mentioned = name => readme.includes(`npm run ${name}`) || (name === 'start' && readme.includes('`npm start`')) || (name === 'test' && readme.includes('`npm test`'));
    expect(scripts.filter(s => !mentioned(s))).toEqual([]);
  });

  test('tells the frontend how to connect: base URLs, the socket token, CORS, the native FCM token', () => {
    for (const text of ['http://<your computer\'s LAN IP>:3000/api/v1', 'auth: { token }', 'CORS_ORIGINS', 'getDevicePushTokenAsync', 'PUT /me/device-token', '/api/docs', 'docs/socket-events.md']) {
      expect([text, readme.includes(text)]).toEqual([text, true]);
    }
  });
});

describe('the load test and the coverage rules', () => {
  test('load-setup refuses the real database (and runs with an unreachable port, so it could not touch it anyway)', () => {
    const res = spawnSync(process.execPath, [path.join(BACKEND, 'scripts', 'load-setup.js'), 'ecoride'], { env: { ...process.env, DB_PORT: '1' }, encoding: 'utf8' });
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/only works on ecoride_test/);
  });

  test('the k6 script has the three thresholds of NFR02 and the generated tokens are not committed', () => {
    const k6 = fs.readFileSync(path.join(BACKEND, 'load', 'search-booking.js'), 'utf8');
    for (const t of ["'http_req_duration{name:search}': ['p(95)<3000']", "'http_req_duration{name:book}': ['p(95)<3000']", "http_req_failed: ['rate<0.01']", "vus: 100", "duration: '3m'"]) expect([t, k6.includes(t)]).toEqual([t, true]);
    expect(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')).toMatch(/code\/backend\/load\/tokens\.json/);
    expect(fs.readFileSync(path.join(BACKEND, 'load', 'RESULTS.md'), 'utf8')).toMatch(/every threshold passed/i);
  });

  test('coverage is enforced overall and for the service layer on its own, over every folder of the backend', () => {
    const jest = require('../../jest.config');
    expect(jest.coverageThreshold.global.lines).toBeGreaterThanOrEqual(60);
    expect(jest.coverageThreshold['./src/services/'].lines).toBeGreaterThanOrEqual(60);
    for (const folder of ['services', 'db', 'jobs', 'lib', 'middleware', 'controllers', 'routes', 'notifications', 'sockets', 'integrations', 'serializers']) {
      expect([folder, jest.collectCoverageFrom.some(g => g.startsWith(`src/${folder}/`))]).toEqual([folder, true]);
    }
  });
});
