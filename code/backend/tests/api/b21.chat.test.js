// Backend phase B21: the per-booking chat (FR23, UC-20). Real server and socket.io-client connections; the push sender is the approved fake (F16).
const http = require('http');
const { io: connectClient } = require('socket.io-client');
const request = require('supertest');
const { makeApp, rebuildTestDb } = require('../helpers/api');
const { checksClean } = require('../helpers/scenario');
const { attachSockets } = require('../../src/sockets');
const userRepo = require('../../src/db/userRepo');

const LAYLA = 1, SARA = 3, KHALED = 4, NOUR = 5;
let ctx, server, io, url;
const clients = [];
const api = () => request(ctx.app);
const as = async id => ({ Authorization: `Bearer ${await ctx.userToken(id)}` });
const get = async (id, path) => api().get(`/api/v1${path}`).set(await as(id));
const post = async (id, path, body) => api().post(`/api/v1${path}`).set(await as(id)).send(body);
const send = (id, bookingId, body) => post(id, `/bookings/${bookingId}/messages`, { body });
const pause = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await pause(10); } return false; };

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = connectClient(url, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
    clients.push(socket);
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}
const collect = (socket, event) => { const got = []; socket.on(event, p => got.push(p)); return got; };

beforeAll(async () => {
  ctx = await makeApp();
  server = http.createServer(ctx.app);
  io = attachSockets(server, ctx.deps);
  ctx.deps.notifier.setIo(io);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  await userRepo.setDeviceToken(ctx.pool, LAYLA, 'token-layla');
  await userRepo.setDeviceToken(ctx.pool, KHALED, 'token-khaled');
});
afterAll(async () => {
  for (const c of clients) c.close();
  await new Promise(r => io.close(r));
  await ctx.close();
  rebuildTestDb();
});
beforeEach(() => ctx.push.clear());

describe('reading the chat', () => {
  test('both people of booking 5 see the 3 seed messages, oldest first, with `mine` set for each reader', async () => {
    const khaled = await get(KHALED, '/bookings/5/messages');
    expect(khaled.status).toBe(200);
    expect(khaled.body.data.map(m => [m.senderId, m.mine])).toEqual([[KHALED, true], [LAYLA, false], [KHALED, true]]);
    expect(khaled.body.data.map(m => m.body)).toEqual(['Hi, can you pick me up in front of the Abdali Mall?', 'Sure, I will be there five minutes before departure.', 'Great, thank you!']);
    expect(khaled.body.meta).toEqual({ chatOpen: true });
    expect(khaled.body.data[0].sentAt).toMatch(/Z$/);

    const layla = await get(LAYLA, '/bookings/5/messages');
    expect(layla.body.data.map(m => m.mine)).toEqual([false, true, false]);
    expect(layla.body.data.map(m => m.id)).toEqual(khaled.body.data.map(m => m.id));
  });

  test('a stranger gets 404, so does an unknown booking; no token is 401', async () => {
    expect((await get(SARA, '/bookings/5/messages')).status).toBe(404);
    expect((await get(SARA, '/bookings/99999/messages')).status).toBe(404);
    expect((await api().get('/api/v1/bookings/5/messages')).status).toBe(401);
    expect((await send(SARA, 5, 'hello')).status).toBe(404); // and cannot write either
  });

  test('`after` returns only newer messages; `limit` caps the page; bad values are 422', async () => {
    const all = (await get(KHALED, '/bookings/5/messages')).body.data;
    const after = await get(KHALED, `/bookings/5/messages?after=${all[0].id}`);
    expect(after.body.data.map(m => m.id)).toEqual([all[1].id, all[2].id]);
    expect((await get(KHALED, `/bookings/5/messages?after=${all[2].id}`)).body.data).toEqual([]);
    expect((await get(KHALED, '/bookings/5/messages?limit=1')).body.data.map(m => m.id)).toEqual([all[0].id]);
    for (const q of ['limit=0', 'limit=201', 'after=-1', 'after=x']) expect([q, (await get(KHALED, `/bookings/5/messages?${q}`)).status]).toEqual([q, 422]);
  });
});

describe('sending', () => {
  test('Khaled posts: 201, both sockets get chat:message, the push goes to Layla only, in the sender\'s own words', async () => {
    const layla = await connect(await ctx.userToken(LAYLA));
    const khaled = await connect(await ctx.userToken(KHALED));
    const forLayla = collect(layla, 'chat:message'), forKhaled = collect(khaled, 'chat:message');

    const res = await send(KHALED, 5, '  I am at the main entrance  ');
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ senderId: KHALED, mine: true, body: 'I am at the main entrance' });
    expect(res.body.data.sentAt).toMatch(/Z$/);
    const id = res.body.data.id;

    expect(await waitFor(() => forLayla.length === 1 && forKhaled.length === 1)).toBe(true);
    expect(forLayla[0]).toEqual({ bookingId: 5, message: { id, senderId: KHALED, body: 'I am at the main entrance', sentAt: res.body.data.sentAt } });
    expect(forKhaled[0]).toEqual(forLayla[0]);

    expect(await waitFor(() => ctx.push.sent.length >= 1)).toBe(true);
    await pause(100); // nothing else may follow
    expect(ctx.push.sent).toHaveLength(1);
    const push = ctx.push.sent[0];
    expect(push.token).toBe('token-layla');
    const { full_name: fullName } = await userRepo.findById(ctx.pool, KHALED);
    expect(push.body).toBe(`${fullName}: I am at the main entrance`); // not translated: no " · " and no Arabic
    expect(push.body).not.toMatch(/ · |[؀-ۿ]/);
    expect(push.data).toMatchObject({ type: 'CHAT_MESSAGE', bookingId: '5', senderName: fullName });

    const history = await get(LAYLA, '/bookings/5/messages');
    expect(history.body.data.at(-1)).toMatchObject({ id, body: 'I am at the main entrance', mine: false });
    await checksClean(ctx.pool, expect);
  });

  test('the driver answers: the push goes to Khaled; the preview is the first 60 characters', async () => {
    const text = 'x'.repeat(100);
    expect((await send(LAYLA, 5, text)).status).toBe(201);
    expect(await waitFor(() => ctx.push.sent.length >= 1)).toBe(true);
    await pause(100);
    expect(ctx.push.sent).toHaveLength(1);
    expect(ctx.push.sent[0].token).toBe('token-khaled');
    expect(ctx.push.sent[0].data.preview).toBe('x'.repeat(60));
    expect(ctx.push.sent[0].body.endsWith(`: ${'x'.repeat(60)}`)).toBe(true);
  });

  test('1000 characters pass, counted as characters (1000 emoji); 1001 is MESSAGE_TOO_LONG; empty and spaces are refused', async () => {
    const emoji = '😀'.repeat(1000);
    const ok = await send(KHALED, 5, emoji);
    expect(ok.status).toBe(201);
    expect(ok.body.data.body).toBe(emoji);
    expect(Array.from(emoji)).toHaveLength(1000); // 2000 UTF-16 units, 4000 bytes: still allowed

    const long = await send(KHALED, 5, 'a'.repeat(1001));
    expect([long.status, long.body.error.code]).toEqual([422, 'MESSAGE_TOO_LONG']);
    expect(long.body.error.details).toEqual({ max: 1000, length: 1001 });
    expect((await send(KHALED, 5, '😀'.repeat(1001))).body.error.code).toBe('MESSAGE_TOO_LONG');
    expect((await send(KHALED, 5, 'a'.repeat(1000))).status).toBe(201);

    for (const body of ['', '    ', '\n\t ']) {
      const res = await send(KHALED, 5, body);
      expect([body, res.status, res.body.error.code]).toEqual([body, 422, 'VALIDATION_FAILED']);
    }
    expect((await post(KHALED, '/bookings/5/messages', {})).status).toBe(422);
    expect((await post(KHALED, '/bookings/5/messages', { body: 'hi', extra: 1 })).status).toBe(422);
    expect((await post(KHALED, '/bookings/5/messages', { body: 5 })).status).toBe(422);
  });
});

describe('when the chat is closed', () => {
  test('a passenger on board (booking 4) cannot chat; the history can still be read', async () => {
    const onBoard = await send(SARA, 4, 'are you close?');
    expect([onBoard.status, onBoard.body.error.code]).toEqual([409, 'CHAT_CLOSED']);
    expect((await send(LAYLA, 4, 'two minutes')).body.error.code).toBe('CHAT_CLOSED');
    const history = await get(SARA, '/bookings/4/messages');
    expect(history.status).toBe(200);
    expect(history.body.meta).toEqual({ chatOpen: false });
  });

  test('a pending request (booking 6) is open (F54): both write before the answer; it stays open on acceptance and closes on cancellation', async () => {
    expect((await get(NOUR, '/bookings/6/messages')).body).toEqual({ data: [], meta: { chatOpen: true } });
    const ask = await send(LAYLA, 6, 'Where exactly is your pick-up?');
    expect(ask.status).toBe(201);
    expect((await send(NOUR, 6, 'At the main gate')).status).toBe(201);

    expect((await post(LAYLA, '/bookings/6/accept', {})).status).toBe(200);
    expect((await get(NOUR, '/bookings/6/messages')).body.meta).toEqual({ chatOpen: true });
    const hello = await send(NOUR, 6, 'Hello, I will be at the gate');
    expect(hello.status).toBe(201);

    expect((await post(NOUR, '/bookings/6/cancel', {})).status).toBe(200); // accepted a moment ago: free
    const after = await send(NOUR, 6, 'sorry');
    expect([after.status, after.body.error.code]).toEqual([409, 'CHAT_CLOSED']);
    const history = await get(LAYLA, '/bookings/6/messages');
    expect(history.body.data.map(m => m.body)).toEqual(['Where exactly is your pick-up?', 'At the main gate', 'Hello, I will be at the gate']);
    expect(history.body.meta).toEqual({ chatOpen: false });
    await checksClean(ctx.pool, expect);
  });
});
