import express from 'express';
import { applyDiscount } from './orders';
import { prisma } from './db';

export function createServer() {
  const app = express();
  app.use(express.json());

  app.get('/orders/:id', async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: Number(req.params.id) } });
    if (!order) return res.status(404).json({ error: 'not found' });
    return res.json(order);
  });

  app.post('/orders/:id/discount', async (req, res) => {
    const id = Number(req.params.id);
    const amount = Number(req.body.amount);
    if (!Number.isFinite(id) || !Number.isFinite(amount)) {
      return res.status(400).json({ error: 'bad input' });
    }
    try {
      const order = await applyDiscount(id, amount);
      return res.json(order);
    } catch (err) {
      const e = err as Error & { status?: number };
      return res.status(e.status || 404).json({ error: e.message });
    }
  });

  return app;
}
