CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  unit VARCHAR(20) NOT NULL,
  default_shelf_life_days INTEGER NOT NULL CHECK (default_shelf_life_days > 0)
);

CREATE TABLE IF NOT EXISTS deliveries (
  id SERIAL PRIMARY KEY,
  number VARCHAR(80) NOT NULL UNIQUE,
  received_at DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS batches (
  id SERIAL PRIMARY KEY,
  delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  initial_quantity NUMERIC(12, 3) NOT NULL CHECK (initial_quantity > 0),
  remaining_quantity NUMERIC(12, 3) NOT NULL CHECK (remaining_quantity >= 0),
  received_at DATE NOT NULL,
  expires_at DATE NOT NULL,
  CHECK (expires_at >= received_at),
  CHECK (remaining_quantity <= initial_quantity)
);

CREATE INDEX IF NOT EXISTS batches_fefo_idx
  ON batches(product_id, expires_at, id)
  WHERE remaining_quantity > 0;

CREATE TABLE IF NOT EXISTS dishes (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL UNIQUE,
  category VARCHAR(80) NOT NULL DEFAULT 'Основное'
);

CREATE TABLE IF NOT EXISTS recipe_items (
  dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (dish_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  status VARCHAR(30) NOT NULL,
  total_portions INTEGER NOT NULL CHECK (total_portions > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id INTEGER NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, dish_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id BIGSERIAL PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  order_id INTEGER REFERENCES orders(id),
  movement_type VARCHAR(30) NOT NULL CHECK (movement_type IN ('delivery', 'order', 'write_off')),
  quantity NUMERIC(12, 3) NOT NULL CHECK (quantity <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

