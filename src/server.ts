import express from 'express';
import { applyDiscount, getOrder, OrderConflictError, OrderNotFoundError } from './orders';

function sendError(res: express.Response, err: unknown) {
  if (err instanceof OrderNotFoundError) return res.status(404).json({ error: err.message });
  if (err instanceof OrderConflictError) return res.status(409).json({ error: err.message });
  console.error(err);
  return res.status(500).json({ error: 'internal error' });
}

export function createServer() {
  const app = express();
  app.use(express.json());

  app.get('/orders/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'bad input' });
    try {
      return res.json(await getOrder(id));
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/orders/:id/discount', async (req, res) => {
    const id = Number(req.params.id);
    const amount = Number(req.body.amount);
    if (!Number.isInteger(id) || !Number.isFinite(amount)) {
      return res.status(400).json({ error: 'bad input' });
    }
    try {
      return res.json(await applyDiscount(id, amount));
    } catch (err) {
      return sendError(res, err);
    }
  });

  return app;
}
