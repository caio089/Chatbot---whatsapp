const { env } = require("./config/env");
const { pool } = require("./db/pool");
const { ensureSchema } = require("./db/schema");
const { createServer } = require("./http/createServer");
const { startWhatsApp } = require("./whatsapp/createBot");

async function main() {
  try {
    await ensureSchema();
    console.log("Schema do pgvector conferido.");
  } catch (error) {
    console.error(
      "Não conectei no banco vetorial. Suba o Docker e rode npm run db:up."
    );
    console.error(error.message);
  }

  const app = createServer();
  const server = app.listen(env.port, () => {
    console.log(`Painel: http://localhost:${env.port}`);
  });

  if (env.whatsappEnabled) {
    startWhatsApp();
  } else {
    console.log("WhatsApp desligado. Para ligar, WHATSAPP_ENABLED=true no .env.");
  }

  const shutdown = async () => {
    server.close();
    await pool.end();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
