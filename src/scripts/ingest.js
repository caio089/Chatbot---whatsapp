const { ensureSchema } = require("../db/schema");
const { pool } = require("../db/pool");
const { ingestFolder } = require("../knowledge/ingestService");

async function main() {
  await ensureSchema();
  const documents = await ingestFolder();
  console.log(`Base pronta: ${documents.length} documentos.`);
  await pool.end();
}

main().catch(async (error) => {
  console.error(error.message);
  await pool.end();
  process.exit(1);
});
