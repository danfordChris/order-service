import { prisma } from './db';

export interface OrderRow {
  id: number;
  status: string;
  total: number;
  version: number;
}

/**
 * Applies a discount to an order: reads the order,
 * calculates the new total, and saves it.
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
