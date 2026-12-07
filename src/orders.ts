import { prisma } from './db';

export interface OrderRow {
  id: number;
  status: string;
  total: number;
  version: number;
}

export class OrderNotFoundError extends Error {
  constructor(orderId: number) {
    super(`order ${orderId} not found`);
    this.name = 'OrderNotFoundError';
  }
}

export class OrderConflictError extends Error {
  constructor(orderId: number, attempts: number) {
    super(`order ${orderId} was modified concurrently; gave up after ${attempts} attempts`);
    this.name = 'OrderConflictError';
  }
}

/** Max write attempts before giving up with a conflict (mapped to HTTP 409). */
export const MAX_ATTEMPTS = 3;

/**
 * Applies a discount using optimistic concurrency control.
 *
 * Read the row, then write only if the version is still the one we read:
 *   UPDATE "Order" SET total = $new, version = version + 1
 *   WHERE id = $id AND version = $readVersion
 *
 * 0 rows affected means another request changed the order between our read
 * and our write. That is a real conflict, never a silent success: we re-read
 * and re-apply, up to MAX_ATTEMPTS, then throw OrderConflictError.
 *
 * This retries the database write inside the service. It is not a test retry.
 * It works across several service instances because the check lives in
 * Postgres, and each statement is a short single-row write (no long locks,
 * no SERIALIZABLE), which keeps us inside the 150 ms p95 budget.
 */
export async function applyDiscount(orderId: number, amount: number): Promise<OrderRow> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const row = await prisma.order.findUnique({ where: { id: orderId } });
    if (!row) throw new OrderNotFoundError(orderId);

    const newTotal = row.total - amount;

    const { count } = await prisma.order.updateMany({
      where: { id: orderId, version: row.version },
      data: { total: newTotal, version: { increment: 1 } },
    });

    if (count === 1) {
      return { id: row.id, status: row.status, total: newTotal, version: row.version + 1 };
    }
    // count === 0: lost the race. Loop to re-read the fresh row and re-apply.
  }
  throw new OrderConflictError(orderId, MAX_ATTEMPTS);
}

export async function getOrder(orderId: number): Promise<OrderRow> {
  const row = await prisma.order.findUnique({ where: { id: orderId } });
  if (!row) throw new OrderNotFoundError(orderId);
  return { id: row.id, status: row.status, total: row.total, version: row.version };
}
