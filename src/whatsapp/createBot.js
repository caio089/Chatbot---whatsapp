const { env } = require("../config/env");
const { answerQuestion } = require("../rag/ragService");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const GREETING = /^(menu|oi|ol[aá]|bom dia|boa tarde|boa noite|hey|opa)$/i;

function welcome(hour) {
  let greeting = "Olá";
  if (hour >= 5 && hour < 12) greeting = "Bom dia";
  else if (hour >= 12 && hour < 18) greeting = "Boa tarde";
  else greeting = "Boa noite";

  return (
    `${greeting}! Eu sou o assistente do RobôZap.\n\n` +
    "Pode perguntar em linguagem natural sobre planos, instalação, o que o robô faz ou cancelamento. " +
    "Eu consulto a base de conhecimento antes de responder."
  );
}

/**
 * Mesma casca do chatbot original (whatsapp-web.js, QR Code, só conversa privada
 * e simulação de digitação). O funil de palavra-chave foi substituído pelo RAG.
 */
function startWhatsApp() {
  const qrcode = require("qrcode-terminal");
  const { Client, LocalAuth } = require("whatsapp-web.js");

  const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
      ],
    },
  });

  client.on("qr", (qr) => {
    console.log("Escaneie o QR Code com o WhatsApp:");
    qrcode.generate(qr, { small: true });
  });

  client.on("ready", () => {
    console.log("WhatsApp conectado.");
  });

  client.on("auth_failure", (message) => {
    console.error("Falha ao autenticar o WhatsApp:", message);
  });

  client.on("disconnected", (reason) => {
    console.log("WhatsApp desconectado:", reason);
  });

  client.on("message", async (message) => {
    try {
      if (!message.from || message.from.endsWith("@g.us")) return;

      const chat = await message.getChat();
      if (chat.isGroup) return;

      const text = message.body ? message.body.trim() : "";
      if (!text || text.length > 2000) return;

      await delay(700);
      await chat.sendStateTyping();
      await delay(700);

      if (GREETING.test(text)) {
        const hour = new Date().getHours();
        await message.reply(welcome(hour));
        return;
      }

      const result = await answerQuestion(text);
      await message.reply(result.answer);
    } catch (error) {
      console.error("Erro ao responder no WhatsApp:", error.message);
      try {
        await message.reply(
          "Não consegui consultar a base agora. Tente de novo em instantes ou use o painel em http://localhost:" +
            env.port
        );
      } catch (replyError) {
        console.error("Também não foi possível avisar o cliente:", replyError.message);
      }
    }
  });

  client.initialize().catch((error) => {
    console.error("O WhatsApp não iniciou. O painel web continua no ar.", error.message);
  });

  return client;
}

module.exports = {
  startWhatsApp,
};
