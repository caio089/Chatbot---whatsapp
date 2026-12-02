const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const provider = (process.env.AI_PROVIDER || "gemini").trim().toLowerCase();
const providers = ["gemini", "openai", "groq"];

if (!providers.includes(provider)) {
  throw new Error("AI_PROVIDER deve ser 'gemini', 'openai' ou 'groq'.");
}

function integer(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} precisa ser um inteiro positivo.`);
  }
  return value;
}

function number(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} precisa ser numérico.`);
  }
  return value;
}

const dimensions = integer("EMBEDDING_DIMENSIONS", 768);
if (dimensions !== 768) {
  throw new Error(
    "EMBEDDING_DIMENSIONS está diferente de 768. A coluna embedding vector(768) precisaria ser recriada junto."
  );
}

const env = {
  provider,
  port: integer("PORT", 3000),
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgres://chatbot:chatbot@localhost:5433/chatbot",
  geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
  openaiApiKey: (process.env.OPENAI_API_KEY || "").trim(),
  groqApiKey: (process.env.GROQ_API_KEY || "").trim(),
  geminiChatModel: process.env.GEMINI_CHAT_MODEL || "gemini-2.5-flash",
  geminiEmbeddingModel:
    process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001",
  openaiChatModel: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
  openaiEmbeddingModel:
    process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
  groqChatModel: process.env.GROQ_CHAT_MODEL || "qwen/qwen3.8-27b",
  groqEmbeddingModel: process.env.GROQ_EMBEDDING_MODEL || "nomic-embed-text-v1.5",
  embeddingProvider: (process.env.EMBEDDING_PROVIDER || (provider === "groq" ? "local" : provider))
    .trim()
    .toLowerCase(),
  localEmbeddingModel:
    process.env.LOCAL_EMBEDDING_MODEL || "Xenova/multilingual-e5-base",
  dimensions,
  similarityThreshold: number("SIMILARITY_THRESHOLD", 0.45),
  retrievalLimit: integer("RETRIEVAL_LIMIT", 4),
  whatsappEnabled: process.env.WHATSAPP_ENABLED === "true",
  knowledgeDir: path.join(__dirname, "..", "..", "knowledge", "base"),
};

if (!["local", "gemini", "openai", "groq"].includes(env.embeddingProvider)) {
  throw new Error("EMBEDDING_PROVIDER deve ser 'local', 'gemini', 'openai' ou 'groq'.");
}

function apiKey() {
  if (env.provider === "gemini") return env.geminiApiKey;
  if (env.provider === "openai") return env.openaiApiKey;
  return env.groqApiKey;
}

function embeddingModel() {
  if (env.embeddingProvider === "local") return env.localEmbeddingModel;
  if (env.embeddingProvider === "gemini") return env.geminiEmbeddingModel;
  if (env.embeddingProvider === "openai") return env.openaiEmbeddingModel;
  return env.groqEmbeddingModel;
}

function chatModel() {
  if (env.provider === "gemini") return env.geminiChatModel;
  if (env.provider === "openai") return env.openaiChatModel;
  return env.groqChatModel;
}

module.exports = {
  env,
  apiKey,
  embeddingModel,
  chatModel,
};
