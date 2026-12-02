const { env, embeddingModel, chatModel } = require("../config/env");
const { embedTexts, generateAnswer } = require("./aiClient");
const { getMeta, searchSimilar } = require("../db/vectorRepository");

const SYSTEM_PROMPT = `Você é o assistente de atendimento do RobôZap no WhatsApp.
Responda em português do Brasil, em tom direto e educado, com no máximo dois parágrafos curtos.
Use somente o contexto recuperado da base de conhecimento.
Não invente preço, prazo, telefone ou funcionalidade que não esteja nesse contexto.
Se o contexto não bastar para responder, diga isso com clareza e oriente o cliente a escrever para suporte@robozap.exemplo.`;

function buildUserPrompt(question, sources) {
  const context = sources
    .map((source, index) => {
      const similarity = source.similarity.toFixed(2);
      return `[${index + 1}] ${source.title} (${source.source}, similaridade ${similarity})\n${source.content}`;
    })
    .join("\n\n");

  return `Contexto recuperado do banco vetorial:\n\n${context}\n\nPergunta do cliente:\n${question}`;
}

function publicChunk(chunk, accepted) {
  return {
    title: chunk.title,
    source: chunk.source,
    chunkIndex: chunk.chunkIndex,
    similarity: Number(chunk.similarity.toFixed(4)),
    excerpt: chunk.content.slice(0, 420),
    accepted,
  };
}

/**
 * Fluxo RAG:
 * 1. A pergunta vira um vetor.
 * 2. O pgvector devolve os trechos mais parecidos.
 * 3. Só os trechos acima do limiar entram no prompt.
 * 4. O modelo escreve a resposta condicionada a esse contexto.
 */
async function answerQuestion(question) {
  const startedAt = Date.now();
  const indexedModel = await getMeta("embedding_model");

  if (indexedModel && indexedModel !== embeddingModel()) {
    const error = new Error(
      `A base foi indexada com ${indexedModel}, mas o .env está em ${embeddingModel()}. Rode npm run ingest outra vez antes de consultar.`
    );
    error.statusCode = 409;
    throw error;
  }

  const [questionEmbedding] = await embedTexts([question], "RETRIEVAL_QUERY");
  const candidates = await searchSimilar(questionEmbedding, env.retrievalLimit);
  const sources = candidates.filter(
    (chunk) => chunk.similarity >= env.similarityThreshold
  );

  const retrieval = {
    provider: env.provider,
    embeddingProvider: env.embeddingProvider,
    embeddingModel: embeddingModel(),
    chatModel: chatModel(),
    dimensions: questionEmbedding.length,
    embeddingPreview: questionEmbedding.slice(0, 8).map((value) => Number(value.toFixed(4))),
    threshold: env.similarityThreshold,
    durationMs: Date.now() - startedAt,
  };

  if (sources.length === 0) {
    return {
      answer:
        "Não encontrei essa informação na base de conhecimento do RobôZap. Posso ajudar com planos, instalação, funcionamento do atendimento ou políticas de cancelamento.",
      grounded: false,
      sources: [],
      candidates: candidates.map((chunk) => publicChunk(chunk, false)),
      retrieval,
    };
  }

  const answer = await generateAnswer(SYSTEM_PROMPT, buildUserPrompt(question, sources));
  retrieval.durationMs = Date.now() - startedAt;

  return {
    answer,
    grounded: true,
    sources: sources.map((chunk) => publicChunk(chunk, true)),
    candidates: candidates.map((chunk) =>
      publicChunk(chunk, chunk.similarity >= env.similarityThreshold)
    ),
    retrieval,
  };
}

module.exports = {
  answerQuestion,
};
