// Stress runner: fires CONCURRENCY simultaneous discount requests at the same
// order, ITERATIONS times, then checks for lost updates.
//
// A status check alone can't see a lost update (the buggy code returns 200
// for both requests). So we also compare the final total with
// start - (number of discounts the server reported as successful).
//
// Usage (server must be running, e.g. `npm start`):
//   node scripts/stress.js
//   STRESS_ITERATIONS=50 STRESS_CONCURRENCY=2 node scripts/stress.js
const http = require('http');

const HOST = process.env.STRESS_HOST || '127.0.0.1';
const PORT = Number(process.env.STRESS_PORT || 3000);
const ORDER_ID = Number(process.env.STRESS_ORDER || 1);
const ITERATIONS = Number(process.env.STRESS_ITERATIONS || 50);
const CONCURRENCY = Number(process.env.STRESS_CONCURRENCY || 2);

function call(method, path, payload) {
  return new Promise((resolve, reject) => {
    const body = payload ? JSON.stringify(payload) : '';
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        path,
        method,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

(async () => {
  const start = await call('GET', `/orders/${ORDER_ID}`);
  if (start.status !== 200) {
    console.error(`cannot read order ${ORDER_ID}: ${start.status}`, start.body);
    process.exit(2);
  }
  const startTotal = start.body.total;

  let ok = 0;
  let conflicts = 0;
  let errors = 0;
  let lostUpdateIterations = 0;

  for (let i = 0; i < ITERATIONS; i++) {
    const before = (await call('GET', `/orders/${ORDER_ID}`)).body.total;
    const results = await Promise.all(
      Array.from({ length: CONCURRENCY }, () => call('POST', `/orders/${ORDER_ID}/discount`, { amount: 1 }))
    );
    const after = (await call('GET', `/orders/${ORDER_ID}`)).body.total;

    const statuses = results.map((r) => r.status);
    const okHere = statuses.filter((s) => s === 200).length;
    ok += okHere;
    conflicts += statuses.filter((s) => s === 409).length;
    errors += statuses.filter((s) => s !== 200 && s !== 409).length;

    const lost = before - okHere !== after;
    if (lost) lostUpdateIterations++;
    console.log(
      `iter ${i + 1}: statuses=${statuses.join(',')} total ${before} -> ${after}` +
        (lost ? `  LOST UPDATE (expected ${before - okHere})` : '')
    );
  }

  const end = (await call('GET', `/orders/${ORDER_ID}`)).body.total;
  const expected = startTotal - ok;
  console.log(
    `\nstress done: ${ITERATIONS} iterations x ${CONCURRENCY} concurrent\n` +
      `  200: ${ok}  409: ${conflicts}  other: ${errors}\n` +
      `  total ${startTotal} -> ${end} (expected ${expected})\n` +
      `  iterations with a lost update: ${lostUpdateIterations}`
  );
  process.exit(lostUpdateIterations > 0 || end !== expected || errors > 0 ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
