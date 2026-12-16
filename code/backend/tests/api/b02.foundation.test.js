// Backend phase B2: HTTP foundation (format, errors, validation, CORS, headers, health, helpers).
const express = require('express');
const request = require('supertest');
const config = require('../../src/config');
const { createPool } = require('../../src/db/pool');
const { makeApp, fakeClock } = require('../helpers/api');
const { AppError } = require('../../src/lib/errors');
const ERROR_CODES = require('../../src/lib/errorCodes');
const { validate, z, phone, password, money, place, parse } = require('../../src/lib/validate');
const { normalizeJordanMobile } = require('../../src/lib/phone');
const { pageOf, toLimitOffset, pageQuery } = require('../../src/lib/pagination');
const { ammanDayRange, ammanToday } = require('../../src/lib/time');
const { iso, dateOnly, money: moneyOut } = require('../../src/lib/serialize');
const { loadAppConfig } = require('../../src/config/app');
const { createLogger } = require('../../src/lib/logger');
const errorHandler = require('../../src/middleware/errorHandler');
const notFound = require('../../src/middleware/notFound');
const { DbError } = require('../../src/db/errors');

const T = new Date('2026-12-01T08:00:00.000Z');
let ctx;

beforeAll(async () => { ctx = await makeApp({ clock: fakeClock(T) }); });
afterAll(async () => { await ctx.close(); });

// A small app with the real error handler, for cases the real routes don't have yet.
function testApp(register) {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => { req.deps = { logger: createLogger('silent') }; next(); });
  register(app);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

describe('health', () => {
  test('GET /api/v1/health -> 200 with the fake clock time', async () => {
    const res = await request(ctx.app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok', db: 'ok', time: '2026-12-01T08:00:00.000Z' } });
  });

  test('an unreachable database -> 503 SERVICE_UNAVAILABLE', async () => {
    const deadPool = createPool(config.db.testName, { port: 1, connectTimeout: 2000 });
    const down = await makeApp({ pool: deadPool });
    try {
      const res = await request(down.app).get('/api/v1/health');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      await down.close();
      await deadPool.end();
    }
  });
});

describe('error format', () => {
  test('unknown route -> 404 ROUTE_NOT_FOUND in the error format', async () => {
    const res = await request(ctx.app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'ROUTE_NOT_FOUND', message: expect.any(String) } });
  });

  test('malformed JSON -> 400 BAD_JSON', async () => {
    const app = testApp(a => a.post('/x', (req, res) => res.json({ ok: true })));
    const res = await request(app).post('/x').set('Content-Type', 'application/json').send('{"a":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });

  test('a zod schema failure -> 422 VALIDATION_FAILED with details[].path', async () => {
    const app = testApp(a => a.post('/x', validate({ body: z.object({ phone, password }).strict() }), (req, res) => res.json({ data: req.valid.body })));
    const bad = await request(app).post('/x').send({ phone: '12345', password: 'abcdefgh', extra: 1 });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    const paths = bad.body.error.details.map(d => d.path);
    expect(paths).toEqual(expect.arrayContaining(['phone', 'password', 'extra']));
    const good = await request(app).post('/x').send({ phone: '0791234567', password: 'Strong123' });
    expect(good.status).toBe(200);
    expect(good.body.data.phone).toBe('+962791234567');
  });

  test('a point outside Jordan -> 422 OUTSIDE_JORDAN', async () => {
    const app = testApp(a => a.post('/x', validate({ body: z.object({ p: place }).strict() }), (req, res) => res.json({})));
    const res = await request(app).post('/x').send({ p: { address: 'Cairo', lng: 31.2, lat: 30.0 } });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OUTSIDE_JORDAN');
  });

  test('a thrown plain Error -> 500 INTERNAL_ERROR without the real message or a stack', async () => {
    const app = testApp(a => a.get('/boom', () => { throw new Error('secret detail'); }));
    const res = await request(app).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|stack/);
  });

  test('a rejected async handler is caught (Express 5)', async () => {
    const app = testApp(a => a.get('/async', async () => { throw new AppError('NOT_FOUND', 'Nothing here'); }));
    const res = await request(app).get('/async');
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Nothing here' });
  });

  test('DbError and domain errors are mapped; unknown domain codes are 500', async () => {
    const dup = new DbError('CONFLICT', { errno: 1062, sqlMessage: "Duplicate entry 'x' for key 'user.uq_user_phone'" });
    const domain = Object.assign(new Error('no seat'), { name: 'BookingError', code: 'CONFLICT' });
    const unknown = Object.assign(new Error('weird'), { name: 'BookingError', code: 'SOMETHING_ELSE' });
    const app = testApp(a => {
      a.get('/dup', () => { throw dup; });
      a.get('/domain', () => { throw domain; });
      a.get('/unknown', () => { throw unknown; });
    });
    const r1 = await request(app).get('/dup');
    expect(r1.status).toBe(409);
    expect(r1.body.error).toMatchObject({ code: 'CONFLICT', details: { constraint: 'uq_user_phone' } });
    expect((await request(app).get('/domain')).status).toBe(409);
    expect((await request(app).get('/unknown')).status).toBe(500);
  });

  test('new AppError with an unknown code throws a TypeError; known codes get their status', () => {
    expect(() => new AppError('NOPE')).toThrow(TypeError);
    for (const [code, status] of Object.entries(ERROR_CODES)) expect(new AppError(code).status).toBe(status);
  });
});

describe('CORS and security headers', () => {
  test('the dashboard origin is allowed, another origin is not, no origin works', async () => {
    const ok = await request(ctx.app).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await request(ctx.app).get('/api/v1/health').set('Origin', 'http://evil.test');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    const none = await request(ctx.app).get('/api/v1/health');
    expect(none.status).toBe(200);
  });

  test('helmet sets x-content-type-options; x-powered-by is gone', async () => {
    const res = await request(ctx.app).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('documentation endpoints', () => {
  test('/api/openapi.json and /api/docs are served', async () => {
    const spec = await request(ctx.app).get('/api/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.1.0');
    const docs = await request(ctx.app).get('/api/docs/');
    expect(docs.status).toBe(200);
    expect(docs.text).toMatch(/swagger/i);
  });
});

describe('lib', () => {
  test('phone normalisation', () => {
    for (const v of ['0791234567', '962791234567', '00962791234567', '+962 79-123-4567', '+962791234567']) expect(normalizeJordanMobile(v)).toBe('+962791234567');
    expect(normalizeJordanMobile('0781234567')).toBe('+962781234567');
    for (const v of ['0761234567', '079123456', '07912345678', '+962601234567', '', null]) expect(normalizeJordanMobile(v)).toBeNull();
  });

  test('money(min, max) gives cents and enforces the range', () => {
    const m = money('1.00', '500.00');
    expect(parse(m, '10')).toBe(1000);
    expect(parse(m, '12.5')).toBe(1250);
    expect(() => parse(m, '0.50')).toThrow(AppError);
    expect(() => parse(m, '500.01')).toThrow(AppError);
    expect(() => parse(m, '1.234')).toThrow(AppError);
  });

  test('pagination', () => {
    const rows = Array.from({ length: 21 }, (_, i) => i);
    expect(pageOf(rows, 1, 20)).toEqual({ items: rows.slice(0, 20), meta: { page: 1, pageSize: 20, hasMore: true } });
    expect(pageOf(rows.slice(0, 5), 2, 20).meta.hasMore).toBe(false);
    expect(toLimitOffset({ page: 3, pageSize: 20 })).toEqual({ limit: 21, offset: 40 });
    const q = z.object(pageQuery).strict();
    expect(q.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(q.safeParse({ pageSize: '101' }).success).toBe(false);
  });

  test('Jordan dates', () => {
    expect(ammanDayRange('2026-12-01')).toEqual({ startUtc: new Date('2026-11-30T21:00:00.000Z'), endUtc: new Date('2026-12-01T21:00:00.000Z') });
    expect(ammanToday(new Date('2026-11-30T21:30:00Z'))).toBe('2026-12-01');
    expect(ammanToday(new Date('2026-11-30T20:59:00Z'))).toBe('2026-11-30');
  });

  test('serializers', () => {
    expect(iso(T)).toBe('2026-12-01T08:00:00.000Z');
    expect(iso(null)).toBeNull();
    expect(dateOnly(new Date('2033-12-31T00:00:00Z'))).toBe('2033-12-31');
    expect(dateOnly('2033-12-31')).toBe('2033-12-31');
    expect(moneyOut('12.1')).toBe('12.10');
    expect(moneyOut('-0.40')).toBe('-0.40');
  });

  test('config: defaults, and invalid values name the key only', () => {
    const secrets = { JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), OSRM_URL: 'http://localhost:5000', NOMINATIM_URL: 'http://localhost:8080' };
    const c = loadAppConfig(secrets);
    expect(c).toMatchObject({ nodeEnv: 'development', host: '0.0.0.0', port: 3000, trustProxy: 0, logLevel: 'info', corsOrigins: ['http://localhost:5173'] });
    expect(loadAppConfig({ ...secrets, CORS_ORIGINS: 'http://a.test, http://b.test' }).corsOrigins).toEqual(['http://a.test', 'http://b.test']);
    expect(() => loadAppConfig({ ...secrets, PORT: 'abc', NODE_ENV: 'staging' })).toThrow('Invalid environment variables: NODE_ENV, PORT');
  });

  test('makeApp refuses a pool that is not the test database', async () => {
    const real = createPool(config.db.name);
    try {
      await expect(makeApp({ pool: real })).rejects.toThrow(/refuses database/);
    } finally {
      await real.end();
    }
  });
});
