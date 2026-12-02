const path = require("path");
const { embeddingModel } = require("../config/env");

let extractorPromise;

function prefixFor(taskType) {
  // O multilingual-e5 foi treinado com esses prefixos.
  // Sem eles a similaridade de cosseno perde qualidade.
  return taskType === "RETRIEVAL_QUERY" ? "query: " : "passage: ";
}

async function loadExtractor() {
  const { pipeline, env: runtime } = await import("@huggingface/transformers");
  runtime.cacheDir = path.join(__dirname, "..", "..", ".cache", "transformers");
  return pipeline("feature-extraction", embeddingModel(), { dtype: "q8" });
}

async function embedLocal(texts, taskType) {
  if (!extractorPromise) {
    console.log(`Carregando o modelo local de embeddings (${embeddingModel()}). Na primeira vez isso baixa os arquivos.`);
    extractorPromise = loadExtractor().catch((error) => {
      extractorPromise = null;
      throw error;
    });
  }

  const extractor = await extractorPromise;
  const prefixed = texts.map((text) => `${prefixFor(taskType)}${text}`);
  const output = await extractor(prefixed, { pooling: "mean", normalize: true });
  const rows = output.tolist();

  if (texts.length === 1 && typeof rows[0] === "number") {
    return [rows];
  }
  return rows;
}

module.exports = {
  embedLocal,
};
