// k6 load test of ride search and booking (NFR02: 95% of search and booking answers within 3 s with 100 concurrent users). Backend phase B28.
// Prepare the data with `npm run load:setup` (it writes tokens.json and searches.json next to this file), start the server on ecoride_test, then:
//   k6 run --summary-export=load/summary.json load/search-booking.js          (BASE_URL=http://localhost:3000 by default)
//
// Every virtual user is one of the 100 passengers. Each round it searches for tomorrow's rides on a random route and, one round in five, requests the
// first ride found and cancels the request at once, so nobody ever reaches the limit of 3 pending requests (and a ride never gets 8).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';

// A booking the server refuses is a business answer (for example RIDE_PENDING_LIMIT: 8 requests are already waiting on that ride), not an error. They are counted by
// code, so the summary shows what they were.
const refused = new Counter('booking_refused');

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const tokens = new SharedArray('tokens', () => JSON.parse(open('./tokens.json')));
const data = new SharedArray('searches', () => [JSON.parse(open('./searches.json'))])[0]; // { date, pairs }

export const options = {
  scenarios: {
    warmup: { executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '30s', target: 100 }], gracefulRampDown: '0s' },
    main: { executor: 'constant-vus', vus: 100, duration: '3m', startTime: '30s' },
  },
  thresholds: {
    'http_req_duration{name:search}': ['p(95)<3000'],
    'http_req_duration{name:book}': ['p(95)<3000'],
    http_req_failed: ['rate<0.01'],
  },
};

export function setup() {
  const health = http.get(`${BASE}/api/v1/health`);
  if (health.status !== 200) throw new Error(`The server is not answering at ${BASE} (health ${health.status}). Start it on ecoride_test first.`);
}

export default function () {
  const headers = { Authorization: `Bearer ${tokens[(__VU - 1) % tokens.length]}`, 'Content-Type': 'application/json' };
  const pair = data.pairs[Math.floor(Math.random() * data.pairs.length)];
  const { pickup, dropoff } = pair;

  const search = http.get(
    `${BASE}/api/v1/rides/search?pickupLng=${pickup.lng}&pickupLat=${pickup.lat}&dropoffLng=${dropoff.lng}&dropoffLat=${dropoff.lat}&date=${data.date}`,
    { headers, tags: { name: 'search' } });
  const found = check(search, { 'search answered 200': r => r.status === 200 }) && search.json('data.rides').length > 0;

  if (found && __ITER % 5 === 0) {
    const book = http.post(`${BASE}/api/v1/bookings`, JSON.stringify({
      rideId: search.json('data.rides.0.rideId'),
      pickup: { address: 'Load test pickup', lng: pickup.lng, lat: pickup.lat },
      dropoff: { address: 'Load test drop-off', lng: dropoff.lng, lat: dropoff.lat },
      paymentMethod: 'wallet',
    }), { headers, tags: { name: 'book' } });
    if (book.status !== 201) {
      const code = String(book.json('error.code'));
      refused.add(1, { status: String(book.status), code });
      console.log('booking refused: ' + book.status + ' ' + code); // k6 prints these lines; the summary only counts them
    }
    if (check(book, { 'booking answered 201': r => r.status === 201 })) {
      const cancel = http.post(`${BASE}/api/v1/bookings/${book.json('data.id')}/cancel`, '{}', { headers, tags: { name: 'cancel' } });
      check(cancel, { 'cancel answered 200': r => r.status === 200 });
    }
  }
  sleep(1);
}
