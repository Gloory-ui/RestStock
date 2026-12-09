import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgresql://reststock:reststock@localhost:5433/reststock',
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL error', error);
});

