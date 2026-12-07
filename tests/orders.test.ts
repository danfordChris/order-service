import { AddressInfo } from 'net';
import { Server } from 'http';
import { applyDiscount, MAX_ATTEMPTS, OrderConflictError } from '../src/orders';
import { createServer } from '../src/server';

/**
 * Wrap the real Prisma client so a test can pause right after a read.
 * That lets us force the exact interleaving that caused the lost update
 * (A reads, B reads, A writes, B writes) on every run instead of hoping
 * the scheduler produces it. No sleeps, no test retries.
 */
jest.mock('../src/db', () => {
  const { PrismaClient } = jest.requireActual('@prisma/client');
  const real = new PrismaClient();
  const hooks: { afterRead: null | (() => Promise<void>); reads: number } = {
    afterRead: null,
    reads: 0,
  };
  const order = {
    findUnique: async (args: unknown) => {
      const row = await real.order.findUnique(args);
      hooks.reads++;
      if (hooks.afterRead) await hooks.afterRead();
      return row;
    },
    updateMany: (args: unknown) => real.order.updateMany(args),
  };
  return {
    prisma: { order, $disconnect: () => real.$disconnect() },
    __real: real,
    __hooks: hooks,
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __real: db, __hooks: hooks } = require('../src/db');

/** Holds the first `n` reads until all `n` have happened, then releases them together. */
function barrierOnFirstReads(n: number) {
  let waiting = 0;
  let release!: () => void;
  const allRead = new Promise<void>((r) => (release = r));
  hooks.afterRead = async () => {
    if (waiting >= n) return; // later reads (retries) go straight through
    waiting++;
    if (waiting === n) release();
    await allRead;
  };
}

const orderId = 1;

beforeEach(async () => {
  hooks.afterRead = null;
  hooks.reads = 0;
  await db.order.upsert({
    where: { id: orderId },
    update: { total: 100, status: 'open', version: 0 },
    create: { id: orderId, total: 100, status: 'open', version: 0 },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe('applyDiscount concurrency', () => {
  test('forced interleaving: both discounts apply, loser retries once', async () => {
    barrierOnFirstReads(2); // both requests read version 0 before either writes

    await Promise.all([applyDiscount(orderId, 10), applyDiscount(orderId, 20)]);

    const row = await db.order.findUnique({ where: { id: orderId } });
    expect(row.total).toBe(70); // 100 - 10 - 20, no lost update
    expect(row.version).toBe(2); // two committed writes
    expect(hooks.reads).toBe(3); // 2 initial reads + 1 retry by the loser
  });

  test('unforced concurrency still applies both discounts', async () => {
    await Promise.all([applyDiscount(orderId, 10), applyDiscount(orderId, 20)]);
    const row = await db.order.findUnique({ where: { id: orderId } });
    expect(row.total).toBe(70);
  });

  test('many concurrent writers: every successful discount is counted', async () => {
    barrierOnFirstReads(5);
    const amounts = [1, 2, 3, 4, 5];
    const results = await Promise.allSettled(amounts.map((a) => applyDiscount(orderId, a)));

    const applied = amounts.filter((_, i) => results[i].status === 'fulfilled');
    const conflicts = results.filter((r) => r.status === 'rejected');
    conflicts.forEach((r) =>
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(OrderConflictError),
    );

    const row = await db.order.findUnique({ where: { id: orderId } });
    // Invariant: total reflects exactly the discounts we reported as successful.
    expect(row.total).toBe(100 - applied.reduce((s, a) => s + a, 0));
    expect(row.version).toBe(applied.length);
  });

  test('gives up with a conflict after MAX_ATTEMPTS when the row keeps changing', async () => {
    // Another writer bumps the version after every read we make.
    hooks.afterRead = async () => {
      await db.order.update({ where: { id: orderId }, data: { version: { increment: 1 } } });
    };

    await expect(applyDiscount(orderId, 10)).rejects.toBeInstanceOf(OrderConflictError);
    expect(hooks.reads).toBe(MAX_ATTEMPTS);

    const row = await db.order.findUnique({ where: { id: orderId } });
    expect(row.total).toBe(100); // our discount was never silently half-applied
  });
});

describe('HTTP mapping', () => {
  let server: Server;
  let base: string;

  beforeAll((done) => {
    server = createServer().listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      done();
    });
  });

  afterAll((done) => {
    server.close(() => done());
  });

  const discount = (id: number, amount: number) =>
    fetch(`${base}/orders/${id}/discount`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount }),
    });

  test('exhausted retries return 409', async () => {
    hooks.afterRead = async () => {
      await db.order.update({ where: { id: orderId }, data: { version: { increment: 1 } } });
    };
    const res = await discount(orderId, 5);
    expect(res.status).toBe(409);
  });

  test('unknown order returns 404', async () => {
    const res = await discount(999999, 5);
    expect(res.status).toBe(404);
  });

  test('successful discount returns 200 with new total and version', async () => {
    const res = await discount(orderId, 5);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: orderId, total: 95, version: 1 });
  });
});
