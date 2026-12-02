const fs = require("fs/promises");
const path = require("path");
const { env, embeddingModel } = require("../config/env");
const { chunkMarkdown } = require("./chunker");
const { embedTexts } = require("../rag/aiClient");
const { replaceDocument, setMeta } = require("../db/vectorRepository");

function slug(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

async function indexDocument({ source, title, content }) {
  const prepared = chunkMarkdown(`# ${title}\n\n${content}`);
  if (prepared.chunks.length === 0) {
    throw new Error("O texto ficou curto demais para virar um documento da base.");
  }

  const embeddings = await embedTexts(prepared.chunks, "RETRIEVAL_DOCUMENT");
  const saved = await replaceDocument({
    source,
    title: title || prepared.title,
    parts: prepared.chunks.map((chunk, index) => ({
      content: chunk,
      embedding: embeddings[index],
    })),
  });

  await setMeta("embedding_provider", env.embeddingProvider);
  await setMeta("embedding_model", embeddingModel());
  await setMeta("embedding_dimensions", String(env.dimensions));

  return { ...saved, title: title || prepared.title, source };
}

async function ingestFolder() {
  const entries = await fs.readdir(env.knowledgeDir);
  const files = entries.filter((name) => name.endsWith(".md")).sort();
  if (files.length === 0) {
    throw new Error("Nenhum markdown encontrado em knowledge/base.");
  }

  const saved = [];
  for (const fileName of files) {
    const fullPath = path.join(env.knowledgeDir, fileName);
    const markdown = await fs.readFile(fullPath, "utf8");
    const parsed = chunkMarkdown(markdown);
    const embeddings = await embedTexts(parsed.chunks, "RETRIEVAL_DOCUMENT");
    const source = `knowledge/base/${fileName}`;

    const document = await replaceDocument({
      source,
      title: parsed.title,
      parts: parsed.chunks.map((chunk, index) => ({
        content: chunk,
        embedding: embeddings[index],
      })),
    });

    saved.push({ source, title: parsed.title, chunks: document.chunks });
    console.log(`Indexado: ${source} (${document.chunks} trechos)`);
  }

  await setMeta("embedding_provider", env.embeddingProvider);
  await setMeta("embedding_model", embeddingModel());
  await setMeta("embedding_dimensions", String(env.dimensions));

  return saved;
}

module.exports = {
  slug,
  indexDocument,
  ingestFolder,
};
