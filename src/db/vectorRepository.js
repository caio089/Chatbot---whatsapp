const { pool } = require("./pool");
const { env } = require("../config/env");

/**
 * O pgvector recebe o vetor como texto '[0.1,0.2,...]'.
 * O valor vai em parâmetro, então não entra concatenado no SQL.
 */
function toVectorLiteral(values) {
  if (!Array.isArray(values) || values.length !== env.dimensions) {
    throw new Error(
      `O embedding veio com ${values?.length ?? 0} dimensões; o banco espera ${env.dimensions}.`
    );
  }

  const parts = values.map((value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      throw new Error("O embedding contém um número inválido.");
    }
    return number.toFixed(8);
  });

  return `[${parts.join(",")}]`;
}

async function getMeta(key) {
  const result = await pool.query(
    "SELECT value FROM app_meta WHERE key = $1",
    [key]
  );
  return result.rows[0]?.value ?? null;
}

async function setMeta(key, value) {
  await pool.query(
    `INSERT INTO app_meta (key, value)
     VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value]
  );
}

async function replaceDocument({ source, title, parts }) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM documents WHERE source = $1", [source]);

    const inserted = await client.query(
      `INSERT INTO documents (source, title)
       VALUES ($1, $2)
       RETURNING id`,
      [source, title]
    );
    const documentId = inserted.rows[0].id;

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      await client.query(
        `INSERT INTO chunks (document_id, chunk_index, content, embedding)
         VALUES ($1, $2, $3, $4::vector)`,
        [documentId, index, part.content, toVectorLiteral(part.embedding)]
      );
    }

    await client.query("COMMIT");
    return { id: documentId, chunks: parts.length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Busca os trechos mais próximos da pergunta.
 * A similaridade é 1 menos a distância de cosseno (<=>).
 */
async function searchSimilar(embedding, limit) {
  const result = await pool.query(
    `SELECT
       c.content,
       c.chunk_index,
       d.title,
       d.source,
       1 - (c.embedding <=> $1::vector) AS similarity
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     ORDER BY c.embedding <=> $1::vector
     LIMIT $2`,
    [toVectorLiteral(embedding), limit]
  );

  return result.rows.map((row) => ({
    content: row.content,
    chunkIndex: row.chunk_index,
    title: row.title,
    source: row.source,
    similarity: Number(row.similarity),
  }));
}

async function listDocuments() {
  const result = await pool.query(
    `SELECT
       d.id,
       d.source,
       d.title,
       d.created_at,
       COUNT(c.id)::int AS chunks
     FROM documents d
     LEFT JOIN chunks c ON c.document_id = d.id
     GROUP BY d.id
     ORDER BY d.title`
  );

  return result.rows;
}

module.exports = {
  getMeta,
  setMeta,
  replaceDocument,
  searchSimilar,
  listDocuments,
};
