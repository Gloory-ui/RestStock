import cors from 'cors';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import {
  batchStatus,
  createOrder,
  getDishSnapshots,
  getStock,
  HttpError,
} from './inventory.js';

export const app = express();

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  }),
);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (_request, response, next) => {
  try {
    const { rows } = await pool.query('SELECT NOW() AS now');
    response.json({ status: 'ok', databaseTime: rows[0].now });
  } catch (error) {
    next(error);
  }
});

app.get('/api/products', async (_request, response, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, unit, default_shelf_life_days AS "defaultShelfLifeDays"
       FROM products ORDER BY name`,
    );
    response.json(rows);
  } catch (error) {
    next(error);
  }
});

app.get('/api/deliveries', async (_request, response, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT d.id, d.number, d.received_at AS "receivedAt", d.created_at AS "createdAt",
             COUNT(b.id)::int AS "batchCount",
             COALESCE(SUM(b.initial_quantity), 0)::float AS "totalQuantity"
      FROM deliveries d
      LEFT JOIN batches b ON b.delivery_id = d.id
      GROUP BY d.id
      ORDER BY d.received_at DESC, d.id DESC
      LIMIT 50
    `);
    response.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/deliveries', async (request, response, next) => {
  const { number, receivedAt, items } = request.body || {};
  if (!String(number || '').trim() || !receivedAt || !Array.isArray(items) || !items.length) {
    return next(new HttpError(400, 'Заполните номер, дату и позиции поставки'));
  }

  const normalizedItems = items.map((item) => ({
    productId: Number(item.productId),
    quantity: Number(item.quantity),
    expiresAt: item.expiresAt,
  }));
  if (
    normalizedItems.some(
      (item) =>
        !Number.isInteger(item.productId) || item.quantity <= 0 || !item.expiresAt,
    )
  ) {
    return next(new HttpError(400, 'Проверьте продукт, количество и срок годности'));
  }
  if (normalizedItems.some((item) => item.expiresAt < receivedAt)) {
    return next(new HttpError(400, 'Срок годности не может быть раньше даты поставки'));
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const deliveryResult = await client.query(
      `INSERT INTO deliveries (number, received_at) VALUES ($1, $2)
       RETURNING id, number, received_at AS "receivedAt", created_at AS "createdAt"`,
      [String(number).trim(), receivedAt],
    );
    const delivery = deliveryResult.rows[0];
    const batches = [];

    for (const item of normalizedItems) {
      const batchResult = await client.query(
        `INSERT INTO batches
           (delivery_id, product_id, initial_quantity, remaining_quantity, received_at, expires_at)
         VALUES ($1, $2, $3, $3, $4, $5)
         RETURNING id, product_id AS "productId", remaining_quantity::float AS "remainingQuantity",
                   received_at AS "receivedAt", expires_at AS "expiresAt"`,
        [delivery.id, item.productId, item.quantity, receivedAt, item.expiresAt],
      );
      const batch = batchResult.rows[0];
      batches.push(batch);
      await client.query(
        `INSERT INTO stock_movements (batch_id, movement_type, quantity)
         VALUES ($1, 'delivery', $2)`,
        [batch.id, item.quantity],
      );
    }

    await client.query('COMMIT');
    response.status(201).json({ ...delivery, batches });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return next(new HttpError(409, 'Поставка с таким номером уже зарегистрирована'));
    }
    next(error);
  } finally {
    client.release();
  }
});

app.get('/api/stock', async (_request, response, next) => {
  try {
    response.json(await getStock());
  } catch (error) {
    next(error);
  }
});

app.get('/api/stock/batches', async (request, response, next) => {
  try {
    const values = [];
    let filter = '';
    if (request.query.productId) {
      values.push(Number(request.query.productId));
      filter = 'WHERE b.product_id = $1';
    }
    const { rows } = await pool.query(
      `SELECT b.id, b.product_id AS "productId", p.name AS "productName", p.unit,
              d.number AS "deliveryNumber", b.initial_quantity::float AS "initialQuantity",
              b.remaining_quantity::float AS "remainingQuantity",
              b.received_at AS "receivedAt", b.expires_at AS "expiresAt"
       FROM batches b
       JOIN products p ON p.id = b.product_id
       JOIN deliveries d ON d.id = b.delivery_id
       ${filter}
       ORDER BY b.expires_at, p.name, b.id`,
      values,
    );
    response.json(
      rows.map((row) => ({ ...row, status: batchStatus(row.expiresAt) })),
    );
  } catch (error) {
    next(error);
  }
});

app.get('/api/dishes', async (_request, response, next) => {
  try {
    response.json(await getDishSnapshots());
  } catch (error) {
    next(error);
  }
});

app.get('/api/stop-list', async (_request, response, next) => {
  try {
    const dishes = await getDishSnapshots();
    response.json(dishes.filter((dish) => !dish.available));
  } catch (error) {
    next(error);
  }
});

app.get('/api/recommendations', async (_request, response, next) => {
  try {
    const dishes = await getDishSnapshots();
    const { rows } = await pool.query(`
      SELECT d.id AS dish_id, p.name AS product_name, MIN(b.expires_at) AS expires_at,
             (MIN(b.expires_at) - CURRENT_DATE)::int AS days_left
      FROM dishes d
      JOIN recipe_items ri ON ri.dish_id = d.id
      JOIN products p ON p.id = ri.product_id
      JOIN batches b ON b.product_id = p.id
      WHERE b.remaining_quantity > 0
        AND b.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE + 3
      GROUP BY d.id, p.name
      ORDER BY days_left, d.id
    `);
    const urgencyByDish = new Map();
    for (const row of rows) {
      if (!urgencyByDish.has(row.dish_id)) urgencyByDish.set(row.dish_id, row);
    }
    const result = dishes
      .filter((dish) => dish.available && urgencyByDish.has(dish.id))
      .map((dish) => {
        const urgency = urgencyByDish.get(dish.id);
        return {
          dishId: dish.id,
          dishName: dish.name,
          possiblePortions: dish.possiblePortions,
          productName: urgency.product_name,
          expiresAt: urgency.expires_at,
          daysLeft: urgency.days_left,
          reason:
            urgency.days_left === 0
              ? `${urgency.product_name}: срок истекает сегодня`
              : `${urgency.product_name}: осталось ${urgency.days_left} дн.`,
        };
      })
      .sort((a, b) => a.daysLeft - b.daysLeft || a.dishName.localeCompare(b.dishName));
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get('/api/orders', async (_request, response, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT o.id, o.status, o.total_portions AS "totalPortions", o.created_at AS "createdAt",
             COALESCE(json_agg(json_build_object(
               'dishId', d.id, 'dishName', d.name, 'quantity', oi.quantity
             ) ORDER BY d.name) FILTER (WHERE d.id IS NOT NULL), '[]') AS items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN dishes d ON d.id = oi.dish_id
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 50
    `);
    response.json(rows);
  } catch (error) {
    next(error);
  }
});

app.post('/api/orders', async (request, response, next) => {
  try {
    response.status(201).json(await createOrder(request.body?.items));
  } catch (error) {
    next(error);
  }
});

if (process.env.NODE_ENV === 'production') {
  const clientDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
  app.use(express.static(clientDist));
}

app.use((_request, response) => {
  response.status(404).json({ message: 'Маршрут не найден' });
});

app.use((error, _request, response, _next) => {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  response.status(status).json({
    message: status >= 500 ? 'Внутренняя ошибка сервера' : error.message,
    details: error.details || undefined,
  });
});

