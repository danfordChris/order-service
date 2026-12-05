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
});
