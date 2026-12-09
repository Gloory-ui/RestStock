import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgresql://reststock:reststock@localhost:5433/reststock',
});

try {
  const schema = await readFile(path.join(currentDir, '../sql/schema.sql'), 'utf8');
  const seed = await readFile(path.join(currentDir, '../sql/seed.sql'), 'utf8');
  await pool.query(schema);
  await pool.query(seed);
  console.log('Database schema and demo data are ready.');
} finally {
  await pool.end();
}

