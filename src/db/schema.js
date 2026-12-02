const fs = require("fs");
const path = require("path");
const { pool } = require("./pool");

const schemaPath = path.join(__dirname, "..", "..", "sql", "001_schema.sql");

async function ensureSchema() {
  const sql = fs.readFileSync(schemaPath, "utf8");
  await pool.query(sql);
}

async function databaseStatus() {
  const ping = await pool.query("SELECT 1 AS ok");
  const counts = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM documents) AS documents,
       (SELECT COUNT(*)::int FROM chunks) AS chunks`
  );

  return {
    connected: ping.rows[0].ok === 1,
    documents: counts.rows[0].documents,
    chunks: counts.rows[0].chunks,
  };
}

module.exports = {
  ensureSchema,
  databaseStatus,
};
