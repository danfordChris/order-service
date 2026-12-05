import { prisma } from '../src/db';
import { applyDiscount } from '../src/orders';

describe('applyDiscount', () => {
  const orderId = 1;

  beforeEach(async () => {
    await prisma.order.upsert({
      where: { id: orderId },
      update: { total: 100, status: 'open', version: 0 },
      create: { id: orderId, total: 100, status: 'open', version: 0 },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test('applies a single discount', async () => {
    const order = await applyDiscount(orderId, 10);
    expect(order.total).toBe(90);
  });

  test('rejects an unknown order', async () => {
    await expect(applyDiscount(999999, 10)).rejects.toThrow('not found');
  });

  test('two concurrent discounts both apply (no lost update)', async () => {
    // Like two customers clicking "apply discount": sometimes at the same
    // moment, sometimes a little apart. About half the runs send both together,
    // the rest send the second one 20 ms later. RACE_JITTER_MS=0 forces "together".
    const gapMs =
      process.env.RACE_JITTER_MS !== undefined
        ? Number(process.env.RACE_JITTER_MS)
        : Math.random() < 0.5 ? 0 : 20;

    await Promise.all([
      applyDiscount(orderId, 10),
      gapMs > 0
        ? new Promise((r) => setTimeout(r, gapMs)).then(() => applyDiscount(orderId, 20))
        : applyDiscount(orderId, 20),
    ]);
    const row = await prisma.order.findUnique({ where: { id: orderId } });
    expect(row).not.toBeNull();
    // 100 - 10 - 20 = 70. If one write overwrites the other, we get 80 or 90.
    expect(row!.total).toBe(70);
  });
});
