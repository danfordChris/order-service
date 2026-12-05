import { prisma } from './db';

export interface OrderRow {
  id: number;
  status: string;
  total: number;
  version: number;
}

/**
 * BUG (intentional, for the Project Dawn task):
 * Non-atomic read-modify-write. Two concurrent calls read the same row,
 * then both write. The second write overwrites the first, and the code
 * ignores the fact that nothing changed.
 */
export async function applyDiscount(orderId: number, amount: number): Promise<OrderRow> {
  const row = await prisma.order.findUnique({ where: { id: orderId } });
  if (!row) throw new Error(`order ${orderId} not found`);

  const newTotal = row.total - amount;

  const updated = await prisma.order.update({
    where: { id: orderId },
    data: { total: newTotal },
  });

  return updated as OrderRow;
}
