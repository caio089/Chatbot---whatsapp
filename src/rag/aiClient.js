const { env, apiKey, embeddingModel, chatModel } = require("../config/env");
const { embedLocal } = require("./localEmbeddings");

class AiConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "AiConfigError";
    this.statusCode = 400;
  }
}

function requireKey() {
  const key = apiKey();
  if (!key) {
    const variables = {
      gemini: "GEMINI_API_KEY",
      openai: "OPENAI_API_KEY",
      groq: "GROQ_API_KEY",
    };
    throw new AiConfigError(
      `Falta a ${variables[env.provider]} no arquivo .env. Sem essa chave não dá para gerar embeddings nem a resposta.`
    );
  }
  return key;
}

async function readJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text };
  }
}

function providerError(provider, response, body) {
  const detail =
    body?.error?.message ||
    body?.error?.status ||
    body?.raw ||
    response.statusText;
  return new Error(`${provider} recusou a chamada (${response.status}): ${detail}`);
}

function l2Normalize(values) {
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error("O modelo devolveu um embedding vazio.");
  }
  return values.map((value) => value / norm);
}

async function embedWithGemini(texts, taskType) {
  const key = requireKey();
  const model = embeddingModel();
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        requests: texts.map((text) => {
          const request = {
            model: `models/${model}`,
            content: { parts: [{ text }] },
            outputDimensionality: env.dimensions,
          };
          // O 001 separa documento e pergunta. O embedding-2 não aceita taskType.
          if (taskType && model === "gemini-embedding-001") {
            request.taskType = taskType;
          }
          return request;
        }),
      }),
    }
  );
  const body = await readJson(response);
  if (!response.ok) throw providerError("Gemini", response, body);

  const embeddings = body.embeddings?.map((item) => item.values);
  if (!embeddings || embeddings.length !== texts.length) {
    throw new Error("O Gemini não devolveu um embedding para cada texto.");
  }
  return embeddings;
}

async function embedWithOpenAI(texts) {
  const key = requireKey();
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: embeddingModel(),
      input: texts,
      dimensions: env.dimensions,
    }),
  });
  const body = await readJson(response);
  if (!response.ok) throw providerError("OpenAI", response, body);

  const ordered = [...(body.data || [])].sort((a, b) => a.index - b.index);
  if (ordered.length !== texts.length) {
    throw new Error("A OpenAI não devolveu um embedding para cada texto.");
  }
  return ordered.map((item) => item.embedding);
}

function withRetrievalPrefix(texts, taskType) {
  const model = embeddingModel();
  if (!model.includes("nomic")) return texts;

  const prefix = taskType === "RETRIEVAL_QUERY" ? "search_query: " : "search_document: ";
  return texts.map((text) => `${prefix}${text}`);
}

async function embedWithGroq(texts, taskType) {
  const key = requireKey();
  const response = await fetch("https://api.groq.com/openai/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: embeddingModel(),
      input: withRetrievalPrefix(texts, taskType),
      encoding_format: "float",
    }),
  });
  const body = await readJson(response);
  if (!response.ok) throw providerError("Groq", response, body);

  const ordered = [...(body.data || [])].sort((a, b) => a.index - b.index);
  if (ordered.length !== texts.length) {
    throw new Error("A Groq não devolveu um embedding para cada texto.");
  }
  return ordered.map((item) => item.embedding);
}

async function embedTexts(texts, taskType) {
  const clean = texts.map((text) => String(text || "").trim()).filter(Boolean);
  if (clean.length !== texts.length) {
    throw new Error("Há um texto vazio na geração de embeddings.");
  }

  const batches = [];
  const size = 16;
  for (let index = 0; index < clean.length; index += size) {
    const slice = clean.slice(index, index + size);
    let vectors;
    if (env.embeddingProvider === "local") vectors = await embedLocal(slice, taskType);
    else if (env.embeddingProvider === "gemini") vectors = await embedWithGemini(slice, taskType);
    else if (env.embeddingProvider === "groq") vectors = await embedWithGroq(slice, taskType);
    else vectors = await embedWithOpenAI(slice);
    // Dimensões reduzidas saem sem norma 1. O cosseno fica estável nos dois lados normalizados.
    batches.push(...vectors.map(l2Normalize));
  }
  return batches;
}

async function generateWithGemini(system, user) {
  const key = requireKey();
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${chatModel()}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2 },
      }),
    }
  );
  const body = await readJson(response);
  if (!response.ok) throw providerError("Gemini", response, body);

  const text = body.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  if (!text) throw new Error("O Gemini devolveu uma resposta vazia.");
  return text;
}

async function generateChat({ providerName, url, system, user }) {
  const key = requireKey();
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: chatModel(),
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const body = await readJson(response);
  if (!response.ok) throw providerError(providerName, response, body);

  const text = body.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error(`${providerName} devolveu uma resposta vazia.`);
  return text;
}

function generateWithOpenAI(system, user) {
  return generateChat({
    providerName: "OpenAI",
    url: "https://api.openai.com/v1/chat/completions",
    system,
    user,
  });
}

function generateWithGroq(system, user) {
  return generateChat({
    providerName: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    system,
    user,
  });
}

function generateAnswer(system, user) {
  if (env.provider === "gemini") return generateWithGemini(system, user);
  if (env.provider === "groq") return generateWithGroq(system, user);
  return generateWithOpenAI(system, user);
}

module.exports = {
  AiConfigError,
  embedTexts,
  generateAnswer,
};
