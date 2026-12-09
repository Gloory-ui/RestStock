import { pool } from './db.js';

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function allocateFefo(batches, requestedQuantity) {
  let remaining = Number(requestedQuantity);
  const allocations = [];

  for (const batch of [...batches].sort((a, b) => {
    const dateCompare = String(a.expiresAt).localeCompare(String(b.expiresAt));
    return dateCompare || Number(a.id) - Number(b.id);
  })) {
    if (remaining <= 0) break;
    const available = Number(batch.remainingQuantity);
    if (available <= 0) continue;
    const quantity = Math.min(available, remaining);
    allocations.push({ batchId: Number(batch.id), quantity });
    remaining = Number((remaining - quantity).toFixed(3));
  }

  return remaining > 0 ? null : allocations;
}

export function batchStatus(expiresAt, today = new Date()) {
  const current = new Date(today);
  current.setHours(0, 0, 0, 0);
  const expiry =
    expiresAt instanceof Date
      ? new Date(expiresAt.getFullYear(), expiresAt.getMonth(), expiresAt.getDate())
      : new Date(`${String(expiresAt).slice(0, 10)}T00:00:00`);
  const days = Math.round((expiry - current) / 86_400_000);
  if (days < 0) return 'expired';
  if (days <= 3) return 'expiring';
  return 'fresh';
}

export async function getStock(db = pool) {
  const { rows } = await db.query(`
    SELECT
      p.id,
      p.name,
      p.unit,
      COALESCE(SUM(b.remaining_quantity) FILTER (
        WHERE b.expires_at >= CURRENT_DATE
      ), 0)::float AS available_quantity,
      COALESCE(SUM(b.remaining_quantity) FILTER (
        WHERE b.expires_at < CURRENT_DATE
      ), 0)::float AS expired_quantity,
      MIN(b.expires_at) FILTER (
        WHERE b.expires_at >= CURRENT_DATE AND b.remaining_quantity > 0
      ) AS next_expiry
    FROM products p
    LEFT JOIN batches b ON b.product_id = p.id
    GROUP BY p.id
    ORDER BY p.name
  `);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    unit: row.unit,
    availableQuantity: Number(row.available_quantity),
    expiredQuantity: Number(row.expired_quantity),
    nextExpiry: row.next_expiry,
  }));
}

export async function getDishSnapshots(db = pool) {
  const [dishResult, recipeResult, stock] = await Promise.all([
    db.query('SELECT id, name, category FROM dishes ORDER BY name'),
    db.query(`
      SELECT ri.dish_id, ri.product_id, ri.quantity::float, p.name AS product_name, p.unit
      FROM recipe_items ri
      JOIN products p ON p.id = ri.product_id
      ORDER BY ri.dish_id, p.name
    `),
    getStock(db),
  ]);

  const stockByProduct = new Map(stock.map((item) => [item.id, item]));
  const recipesByDish = new Map();
  for (const row of recipeResult.rows) {
    if (!recipesByDish.has(row.dish_id)) recipesByDish.set(row.dish_id, []);
    recipesByDish.get(row.dish_id).push({
      productId: row.product_id,
      productName: row.product_name,
      quantity: Number(row.quantity),
      unit: row.unit,
    });
  }

  return dishResult.rows.map((dish) => {
    const recipe = recipesByDish.get(dish.id) || [];
    const missing = recipe
      .map((item) => {
        const available = stockByProduct.get(item.productId)?.availableQuantity || 0;
        return available < item.quantity
          ? { ...item, availableQuantity: available }
          : null;
      })
      .filter(Boolean);
    const possiblePortions = recipe.length
      ? Math.max(
          0,
          Math.floor(
            Math.min(
              ...recipe.map((item) =>
                (stockByProduct.get(item.productId)?.availableQuantity || 0) /
                item.quantity,
              ),
            ),
          ),
        )
      : 0;

    return {
      ...dish,
      recipe,
      available: recipe.length > 0 && missing.length === 0,
      possiblePortions,
      missing,
    };
  });
}

export async function createOrder(items) {
  const normalized = new Map();
  for (const item of items || []) {
    const dishId = Number(item.dishId);
    const quantity = Number(item.quantity);
    if (!Number.isInteger(dishId) || !Number.isInteger(quantity) || quantity <= 0) {
      throw new HttpError(400, 'Укажите блюда и положительное количество порций');
    }
    normalized.set(dishId, (normalized.get(dishId) || 0) + quantity);
  }
  if (normalized.size === 0) throw new HttpError(400, 'Заказ не может быть пустым');

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    const dishIds = [...normalized.keys()];
    const { rows: recipes } = await client.query(
      `SELECT d.id AS dish_id, d.name AS dish_name, ri.product_id,
              ri.quantity::float, p.name AS product_name, p.unit
       FROM dishes d
       LEFT JOIN recipe_items ri ON ri.dish_id = d.id
       LEFT JOIN products p ON p.id = ri.product_id
       WHERE d.id = ANY($1::int[])`,
      [dishIds],
    );

    const foundDishes = new Set(recipes.map((row) => row.dish_id));
    if (foundDishes.size !== dishIds.length || recipes.some((row) => !row.product_id)) {
      throw new HttpError(400, 'Для одного из блюд не найдена рецептура');
    }

    const required = new Map();
    const dishNames = new Map();
    for (const row of recipes) {
      dishNames.set(row.dish_id, row.dish_name);
      const total = Number(row.quantity) * normalized.get(row.dish_id);
      const current = required.get(row.product_id) || {
        productId: row.product_id,
        productName: row.product_name,
        unit: row.unit,
        quantity: 0,
      };
      current.quantity = Number((current.quantity + total).toFixed(3));
      required.set(row.product_id, current);
    }

    const productIds = [...required.keys()];
    const { rows: batchRows } = await client.query(
      `SELECT id, product_id, remaining_quantity::float, expires_at
       FROM batches
       WHERE product_id = ANY($1::int[])
         AND remaining_quantity > 0
         AND expires_at >= CURRENT_DATE
       ORDER BY product_id, expires_at, id
       FOR UPDATE`,
      [productIds],
    );

    const batchesByProduct = new Map();
    for (const row of batchRows) {
      if (!batchesByProduct.has(row.product_id)) batchesByProduct.set(row.product_id, []);
      batchesByProduct.get(row.product_id).push({
        id: row.id,
        remainingQuantity: Number(row.remaining_quantity),
        expiresAt: row.expires_at,
      });
    }

    const allAllocations = new Map();
    const missing = [];
    for (const product of required.values()) {
      const batches = batchesByProduct.get(product.productId) || [];
      const available = batches.reduce((sum, batch) => sum + batch.remainingQuantity, 0);
      const allocations = allocateFefo(batches, product.quantity);
      if (!allocations) {
        missing.push({
          productId: product.productId,
          productName: product.productName,
          unit: product.unit,
          requiredQuantity: product.quantity,
          availableQuantity: Number(available.toFixed(3)),
        });
      } else {
        allAllocations.set(product.productId, allocations);
      }
    }

    if (missing.length) {
      throw new HttpError(409, 'Недостаточно ингредиентов для заказа', missing);
    }

    const totalPortions = [...normalized.values()].reduce((sum, value) => sum + value, 0);
    const orderResult = await client.query(
      `INSERT INTO orders (status, total_portions) VALUES ('completed', $1) RETURNING id, created_at`,
      [totalPortions],
    );
    const order = orderResult.rows[0];

    for (const [dishId, quantity] of normalized) {
      await client.query(
        `INSERT INTO order_items (order_id, dish_id, quantity) VALUES ($1, $2, $3)`,
        [order.id, dishId, quantity],
      );
    }

    for (const allocations of allAllocations.values()) {
      for (const allocation of allocations) {
        await client.query(
          `UPDATE batches SET remaining_quantity = remaining_quantity - $1 WHERE id = $2`,
          [allocation.quantity, allocation.batchId],
        );
        await client.query(
          `INSERT INTO stock_movements (batch_id, order_id, movement_type, quantity)
           VALUES ($1, $2, 'order', $3)`,
          [allocation.batchId, order.id, -allocation.quantity],
        );
      }
    }

    await client.query('COMMIT');
    return {
      id: order.id,
      createdAt: order.created_at,
      status: 'completed',
      totalPortions,
      items: [...normalized].map(([dishId, quantity]) => ({
        dishId,
        dishName: dishNames.get(dishId),
        quantity,
      })),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

