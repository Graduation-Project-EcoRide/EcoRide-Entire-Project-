// The end-to-end stack (backend phase B29): the real Express app behind a real HTTP server on a free port, the real Socket.io server, the real tracker, the real
// notifier and a scheduler whose jobs are run by hand (runJob, never cron), on the test database with the fake clock and the approved fakes (F16): the fake
// OTP sender, the fake push sender and the fake maps server. Flows talk to it exactly like the Expo app and the admin dashboard will: over HTTP and sockets.
const http = require('http');
const request = require('supertest');
const { io: connectClient } = require('socket.io-client');
const { makeApp, rebuildTestDb } = require('./api');
const { checksClean } = require('./scenario');
const { startFakeMaps } = require('../fakes/mapsServer');
const { createOsrm } = require('../../src/integrations/osrm');
const { createNominatim } = require('../../src/integrations/nominatim');
const { attachSockets } = require('../../src/sockets');
const { createScheduler } = require('../../src/jobs/scheduler');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%fake\n');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;

// Every ride of the flows goes from A to B; passengers are picked up near A and dropped off near B (about 9.4 km).
const A = { address: 'Sweileh', lng: 35.85, lat: 31.95 };
const B = { address: 'Downtown', lng: 35.95, lat: 31.95 };
const NEAR_A = { address: 'Near Sweileh', lng: 35.86, lat: 31.95 };
const NEAR_B = { address: 'Near Downtown', lng: 35.94, lat: 31.95 };

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(10); }
  return false;
}

async function startStack() {
  const maps = await startFakeMaps();
  const ctx = await makeApp({ deps: {
    maps: { osrm: createOsrm({ baseUrl: maps.url, timeoutMs: 1000 }), nominatim: createNominatim({ baseUrl: maps.url, timeoutMs: 1000 }) },
    limits: { otp: 100000, login: 100000 },
  } });
  const server = http.createServer(ctx.app);
  const io = attachSockets(server, ctx.deps);
  ctx.deps.notifier.setIo(io);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // everything the notifier is asked to send, in order (the notifier still sends it)
  const sent = [];
  const realDispatch = ctx.deps.notifier.dispatch.bind(ctx.deps.notifier);
  ctx.deps.notifier.dispatch = items => { sent.push(...items); return realDispatch(items); };
  const scheduler = createScheduler({ pool: ctx.pool, clock: ctx.clock, notifier: ctx.deps.notifier, tracker: ctx.deps.tracker, logger: { info() {}, warn() {}, error() {} } });

  const sockets = [];
  const s = {
    baseUrl, ctx, maps, sent,
    api: request(baseUrl),
    pool: ctx.pool, clock: ctx.clock, push: ctx.push, otp: ctx.otp, deps: ctx.deps,
    at: ms => new Date(ctx.clock.now().getTime() + ms),

    // JSON calls. token may be null (no Authorization header).
    async call(method, token, path, body) {
      let req = s.api[method](`/api/v1${path}`);
      if (token) req = req.set('Authorization', `Bearer ${token}`);
      return body === undefined ? req : req.send(body);
    },
    get: (token, path) => s.call('get', token, path),
    post: (token, path, body = {}) => s.call('post', token, path, body),
    put: (token, path, body = {}) => s.call('put', token, path, body),
    patch: (token, path, body = {}) => s.call('patch', token, path, body),
    del: (token, path, body) => s.call('delete', token, path, body),
    // A link the API gave us (it already starts with /api/v1, like a photo, a proof or an evidence URL), with the token.
    link: (token, url) => s.api.get(url).set('Authorization', `Bearer ${token}`).buffer(true).parse((res, cb) => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    }),
    // multipart: text fields plus files ({ name: Buffer })
    upload(method, token, path, fields = {}, files = {}) {
      let req = s.api[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      for (const [k, buf] of Object.entries(files)) req = req.attach(k, buf, `${k}.bin`);
      return req;
    },

    // A socket.io client with the same token as REST. events(name) collects what arrives; emit sends and resolves with the acknowledgement.
    async socket(token) {
      const raw = await new Promise((resolve, reject) => {
        const c = connectClient(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
        c.on('connect', () => resolve(c));
        c.on('connect_error', reject);
      });
      sockets.push(raw);
      const collected = {};
      return {
        raw,
        events(name) {
          if (!collected[name]) { collected[name] = []; raw.on(name, p => collected[name].push(p)); }
          return collected[name];
        },
        emit: (event, payload) => new Promise(resolve => raw.emit(event, payload, resolve)),
        close: () => raw.close(),
      };
    },

    // Runs one scheduled job now, with the fake clock. Answers what the job returned.
    runJob: name => scheduler.runJob(name),
    // The notifier items sent so far that match (a type of user notification, or a socket event) and, optionally, one user.
    sentOf(typeOrEvent, userId) { return sent.filter(i => (i.type === typeOrEvent || i.event === typeOrEvent) && (userId === undefined || i.userId === userId)); },

    async stop() {
      for (const c of sockets) c.close();
      await new Promise(r => io.close(r));
      await maps.close();
      await ctx.close();
      rebuildTestDb(); // every flow ends by rebuilding the test database, like every test file that commits
    },
  };
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// Steps every flow needs, done the way the apps do them
// ---------------------------------------------------------------------------------------------------------------------
let phoneCounter = 0;
const nextPhone = () => `0788${String(100000 + ++phoneCounter)}`; // 0788100001, ...

// UC-01: register, take the code the fake OTP sender "sent", verify. Returns { id, token, phone (+962...), fullName }.
async function registerUser(s, fullName, local = nextPhone(), password = 'Test@1234') {
  const reg = await s.post(null, '/auth/register', { fullName, phone: local, password });
  if (reg.status !== 202) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);
  const phone = `+962${local.slice(1)}`;
  const verified = await s.post(null, '/auth/register/verify', { phone: local, code: s.otp.lastCode(phone) });
  if (verified.status !== 201) throw new Error(`verify failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  return { id: verified.body.data.user.id, token: verified.body.data.token, phone, local, fullName, password };
}

const adminTokens = {};
async function adminLogin(s, username, password = 'Test@1234') {
  if (!adminTokens[`${s.baseUrl}${username}`]) {
    const res = await s.post(null, '/admin/auth/login', { username, password });
    if (res.status !== 200) throw new Error(`admin login failed: ${res.status}`);
    adminTokens[`${s.baseUrl}${username}`] = res.body.data.token;
  }
  return adminTokens[`${s.baseUrl}${username}`];
}

// UC-17: the user submits a CliQ top-up with its proof, Finance approves it. Returns the transaction id.
let referenceCounter = 0;
async function topUp(s, user, amount) {
  const sub = await s.upload('post', user.token, '/wallet/topups', {
    amount: Number(amount).toFixed(2), cliqReference: `E2E-${Date.now()}-${++referenceCounter}`, transferAt: new Date(s.clock.now().getTime() - HOUR).toISOString() }, { proof: PNG });
  if (sub.status !== 201) throw new Error(`top-up failed: ${sub.status} ${JSON.stringify(sub.body)}`);
  const finance = await adminLogin(s, 'finance');
  const ok = await s.post(finance, `/admin/finance/topups/${sub.body.data.id}/approve`, {});
  if (ok.status !== 200) throw new Error(`top-up approval failed: ${ok.status} ${JSON.stringify(ok.body)}`);
  return sub.body.data.id;
}

// UC-15, UC-18: the user applies as a driver, Verification approves, the user switches to driver mode. Returns the user.
let plateCounter = 0;
async function becomeDriver(s, user, { licenceExpiry = '2031-05-01', plate } = {}) {
  const fields = { plateNumber: plate || `E2E-${++plateCounter}`, vehicleModel: 'Kia EV6', vehicleColor: 'Green', vehicleType: 'electric', seatCapacity: '4',
    drivingLicenceExpiry: licenceExpiry, vehicleLicenceExpiry: '2031-06-01', acceptTerms: 'true' };
  const applied = await s.upload('post', user.token, '/driver/application', fields, { drivingLicence: PNG, vehicleLicence: PDF, insurance: JPEG });
  if (applied.status !== 201) throw new Error(`application failed: ${applied.status} ${JSON.stringify(applied.body)}`);
  const verification = await adminLogin(s, 'verification');
  const approved = await s.post(verification, `/admin/verification/items/${user.id}/approve`, {});
  if (approved.status !== 200) throw new Error(`approval failed: ${approved.status} ${JSON.stringify(approved.body)}`);
  const mode = await s.patch(user.token, '/me/mode', { mode: 'driver' });
  if (mode.status !== 200) throw new Error(`mode switch failed: ${mode.status} ${JSON.stringify(mode.body)}`);
  return user;
}

// UC-12: a ride from A to B departing `departIn` ms from now (the route comes from the fake maps server).
async function createRide(s, driver, { departIn = 2 * HOUR, seats = 3, start = A, end = B } = {}) {
  const res = await s.post(driver.token, '/rides', { start, end, departureAt: s.at(departIn).toISOString(), seats });
  if (res.status !== 201) throw new Error(`ride creation failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

// UC-03: the passenger finds the ride by searching and requests a seat. Returns the booking.
async function findAndRequest(s, passenger, ride, paymentMethod = 'wallet') {
  const { ammanToday } = require('../../src/lib/time');
  const date = ammanToday(new Date(ride.departureAt));
  const found = await s.get(passenger.token, `/rides/search?pickupLng=${NEAR_A.lng}&pickupLat=${NEAR_A.lat}&dropoffLng=${NEAR_B.lng}&dropoffLat=${NEAR_B.lat}&date=${date}`);
  if (found.status !== 200 || !found.body.data.rides.some(r => r.rideId === ride.id)) throw new Error(`search did not find ride ${ride.id}: ${found.status} ${JSON.stringify(found.body).slice(0, 200)}`);
  const booked = await s.post(passenger.token, '/bookings', { rideId: ride.id, pickup: NEAR_A, dropoff: NEAR_B, paymentMethod });
  if (booked.status !== 201) throw new Error(`booking request failed: ${booked.status} ${JSON.stringify(booked.body)}`);
  return booked.body.data;
}

// UC-14: the driver accepts a request.
async function accept(s, driver, bookingId) {
  const res = await s.post(driver.token, `/bookings/${bookingId}/accept`, {});
  if (res.status !== 200) throw new Error(`accept failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

// UC-26 step 1: move the clock to the start window of the ride and start it.
async function startRide(s, driver, ride) {
  s.clock.set(new Date(new Date(ride.departureAt).getTime() - 5 * MIN));
  const res = await s.post(driver.token, `/rides/${ride.id}/start`, { backgroundLocationGranted: true });
  if (res.status !== 200) throw new Error(`start failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

// UC-26 steps 2-3: the driver reaches the pickup point and the passenger boards.
async function boardPassenger(s, driver, bookingId) {
  const arrived = await s.post(driver.token, `/bookings/${bookingId}/arrived`, { lng: NEAR_A.lng, lat: NEAR_A.lat });
  if (arrived.status !== 200) throw new Error(`arrived failed: ${arrived.status} ${JSON.stringify(arrived.body)}`);
  const boarded = await s.post(driver.token, `/bookings/${bookingId}/on-board`, {});
  if (boarded.status !== 200) throw new Error(`on-board failed: ${boarded.status} ${JSON.stringify(boarded.body)}`);
}

// A whole trip up to the drop-off, through the endpoints only (no GPS fixes: the app was silent, so the fare is by the planned distance, F44): ride, request,
// accept, start, pick up, drop off. Returns { ride, booking, drop } where drop is the answer of the drop-off.
async function tripToDropOff(s, driver, passenger, { paymentMethod = 'wallet', departIn = 3 * HOUR, ride: existing } = {}) {
  const ride = existing || await createRide(s, driver, { departIn });
  const booking = await findAndRequest(s, passenger, ride, paymentMethod);
  await accept(s, driver, booking.id);
  await startRide(s, driver, ride);
  await boardPassenger(s, driver, booking.id);
  const drop = await s.post(driver.token, `/bookings/${booking.id}/drop-off`, {});
  if (drop.status !== 200) throw new Error(`drop-off failed: ${drop.status} ${JSON.stringify(drop.body)}`);
  return { ride, booking, drop: drop.body.data };
}

// The 6 consistency queries of the database layer: nothing may be out of step after a flow.
const expectChecksClean = s => checksClean(s.pool, expect);
const wallet = async (s, user) => (await s.get(user.token, '/wallet')).body.data;

module.exports = {
  startStack, registerUser, adminLogin, topUp, becomeDriver, createRide, findAndRequest, accept, startRide, boardPassenger, tripToDropOff, expectChecksClean, wallet,
  PNG, PDF, JPEG, SEC, MIN, HOUR, DAY, A, B, NEAR_A, NEAR_B, sleep, waitFor,
};
