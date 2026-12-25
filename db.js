const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  console.warn("DATABASE_URL не задан — база данных отключена.");
}

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
  : null;

async function query(text, params) {
  if (!pool) throw new Error("DATABASE_URL is not configured");
  return pool.query(text, params);
}

module.exports = { pool, query };
