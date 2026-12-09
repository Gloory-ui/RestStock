INSERT INTO products (name, unit, default_shelf_life_days) VALUES
  ('Куриное филе', 'кг', 3),
  ('Помидоры', 'кг', 7),
  ('Картофель', 'кг', 30),
  ('Рис', 'кг', 365),
  ('Сыр', 'кг', 14),
  ('Салат айсберг', 'кг', 5)
ON CONFLICT (name) DO UPDATE SET
  unit = EXCLUDED.unit,
  default_shelf_life_days = EXCLUDED.default_shelf_life_days;

INSERT INTO dishes (name, category) VALUES
  ('Цезарь с курицей', 'Салаты'),
  ('Курица с рисом', 'Основное'),
  ('Овощной салат', 'Салаты'),
  ('Картофель по-деревенски', 'Гарниры')
ON CONFLICT (name) DO UPDATE SET category = EXCLUDED.category;

INSERT INTO recipe_items (dish_id, product_id, quantity)
SELECT d.id, p.id, v.quantity
FROM (VALUES
  ('Цезарь с курицей', 'Куриное филе', 0.150::numeric),
  ('Цезарь с курицей', 'Помидоры', 0.080::numeric),
  ('Цезарь с курицей', 'Сыр', 0.030::numeric),
  ('Цезарь с курицей', 'Салат айсберг', 0.100::numeric),
  ('Курица с рисом', 'Куриное филе', 0.200::numeric),
  ('Курица с рисом', 'Рис', 0.150::numeric),
  ('Овощной салат', 'Помидоры', 0.150::numeric),
  ('Овощной салат', 'Салат айсберг', 0.120::numeric),
  ('Овощной салат', 'Сыр', 0.040::numeric),
  ('Картофель по-деревенски', 'Картофель', 0.250::numeric)
) AS v(dish_name, product_name, quantity)
JOIN dishes d ON d.name = v.dish_name
JOIN products p ON p.name = v.product_name
ON CONFLICT (dish_id, product_id) DO UPDATE SET quantity = EXCLUDED.quantity;

DO $$
DECLARE
  demo_delivery_id INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM deliveries WHERE number = 'DEMO-001') THEN
    INSERT INTO deliveries (number, received_at)
    VALUES ('DEMO-001', CURRENT_DATE)
    RETURNING id INTO demo_delivery_id;

    INSERT INTO batches
      (delivery_id, product_id, initial_quantity, remaining_quantity, received_at, expires_at)
    SELECT demo_delivery_id, p.id, v.quantity, v.quantity, CURRENT_DATE, CURRENT_DATE + v.days_left
    FROM (VALUES
      ('Куриное филе', 2.000::numeric, 2),
      ('Куриное филе', 3.000::numeric, 3),
      ('Салат айсберг', 1.500::numeric, 1),
      ('Помидоры', 4.000::numeric, 5),
      ('Сыр', 2.000::numeric, 10),
      ('Рис', 8.000::numeric, 300),
      ('Картофель', 12.000::numeric, 20)
    ) AS v(product_name, quantity, days_left)
    JOIN products p ON p.name = v.product_name;

    INSERT INTO stock_movements (batch_id, movement_type, quantity)
    SELECT id, 'delivery', initial_quantity
    FROM batches
    WHERE delivery_id = demo_delivery_id;
  END IF;
END $$;

