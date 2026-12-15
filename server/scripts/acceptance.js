import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import request from 'supertest';

const schema = `acceptance_${randomUUID().replaceAll('-', '')}`;
process.env.PGOPTIONS = `-c search_path=${schema}`;
const { pool } = await import('../src/db.js');
const { app } = await import('../src/app.js');
const api = request(app);
let schemaCreated = false;

try {
  await pool.query(`CREATE SCHEMA ${schema}`);
  schemaCreated = true;
  for (const file of ['schema.sql', 'seed.sql']) {
    await pool.query(await readFile(new URL(`../sql/${file}`, import.meta.url), 'utf8'));
  }
  const { rows: [dates] } = await pool.query(
    'SELECT CURRENT_DATE::text AS today, (CURRENT_DATE + 1)::text AS tomorrow',
  );
  const products = (await api.get('/api/products').expect(200)).body;
  const chicken = products.find((product) => product.name === 'Куриное филе');
  const dishes = (await api.get('/api/dishes').expect(200)).body;
  const rice = dishes.find((dish) => dish.name === 'Курица с рисом');
  const delivery = await api.post('/api/deliveries').send({
    number: 'ACCEPTANCE-001',
    receivedAt: dates.today,
    items: [{ productId: chicken.id, quantity: 0.2, expiresAt: dates.tomorrow }],
  }).expect(201);
  const batchId = delivery.body.batches[0].id;
  const order = (quantity) => api.post('/api/orders').send({
    items: [{ dishId: rice.id, quantity }],
  });
  const stock = async () => (await api.get('/api/stock/batches').expect(200)).body;

  await order(1).expect(201);
  const before = await stock();
  assert.equal(before.find((batch) => batch.id === batchId).remainingQuantity, 0);
  await order(1000).expect(409);
  assert.deepEqual(await stock(), before);
  await order(25).expect(201);
  const stopped = (await api.get('/api/stop-list').expect(200)).body;
  assert(stopped.some((dish) => dish.id === rice.id));
  await api.post('/api/deliveries').send({
    number: 'ACCEPTANCE-002',
    receivedAt: dates.today,
    items: [{ productId: chicken.id, quantity: 0.2, expiresAt: dates.tomorrow }],
  }).expect(201);
  const restored = (await api.get('/api/stop-list').expect(200)).body;
  assert(!restored.some((dish) => dish.id === rice.id));
  console.log('PASS: delivery, FEFO, atomic refusal, stop-list and restock');
} finally {
  try {
    if (schemaCreated) await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  } finally {
    await pool.end();
  }
}
