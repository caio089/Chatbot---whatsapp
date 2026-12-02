const express = require("express");
const path = require("path");
const { env, apiKey, chatModel, embeddingModel } = require("../config/env");
const { databaseStatus } = require("../db/schema");
const { listDocuments } = require("../db/vectorRepository");
const { answerQuestion } = require("../rag/ragService");
const { AiConfigError } = require("../rag/aiClient");
const { indexDocument, ingestFolder, slug } = require("../knowledge/ingestService");

function cleanText(value, max) {
  return String(value || "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function safeMessage(error) {
  const message = (error.message || "Erro inesperado.").replace(/gsk_[A-Za-z0-9]+/g, "gsk_***");
  if (/AIza|sk-|gsk_|api[_-]?key\s*[:=]/i.test(message)) {
    return "A chamada ao modelo falhou. Confira a chave no arquivo .env.";
  }
  return message;
}

function sendError(response, error) {
  console.error(error);

  if (error.code === "ECONNREFUSED" || error.code === "ENOTFOUND") {
    return response.status(503).json({
      error: "O Postgres com pgvector não está acessível. Rode npm run db:up e aguarde o container ficar pronto.",
    });
  }

  const status = error.statusCode || (error instanceof AiConfigError ? 400 : 500);
  response.status(status).json({ error: safeMessage(error) });
}

function createServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(express.static(path.join(__dirname, "..", "..", "public")));

  app.get("/api/health", async (_request, response) => {
    try {
      const database = await databaseStatus();
      response.json({
        ok: true,
        database,
        provider: env.provider,
        chatModel: chatModel(),
        embeddingModel: embeddingModel(),
        hasApiKey: Boolean(apiKey()),
        whatsappEnabled: env.whatsappEnabled,
        threshold: env.similarityThreshold,
      });
    } catch (error) {
      response.status(503).json({
        ok: false,
        database: { connected: false, documents: 0, chunks: 0 },
        provider: env.provider,
        hasApiKey: Boolean(apiKey()),
        whatsappEnabled: env.whatsappEnabled,
        error: "O Postgres com pgvector não está acessível. Rode npm run db:up.",
      });
    }
  });

  app.get("/api/documents", async (_request, response) => {
    try {
      response.json({ documents: await listDocuments() });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/chat", async (request, response) => {
    try {
      const question = cleanText(request.body?.question, 2000);
      if (question.length < 2) {
        return response.status(400).json({
          error: "Escreva uma pergunta com pelo menos 2 caracteres.",
        });
      }

      const result = await answerQuestion(question);
      response.json({ question, ...result });
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/documents", async (request, response) => {
    try {
      const title = cleanText(request.body?.title, 120);
      const content = cleanText(request.body?.content, 20000);
      if (title.length < 3 || content.length < 40) {
        return response.status(400).json({
          error: "Informe um título (mínimo 3 caracteres) e um texto (mínimo 40).",
        });
      }

      const saved = await indexDocument({
        source: `painel/${slug(title) || "documento"}`,
        title,
        content,
      });
      response.status(201).json(saved);
    } catch (error) {
      sendError(response, error);
    }
  });

  app.post("/api/ingest", async (_request, response) => {
    try {
      const documents = await ingestFolder();
      response.json({ documents });
    } catch (error) {
      sendError(response, error);
    }
  });

  return app;
}

module.exports = {
  createServer,
};
