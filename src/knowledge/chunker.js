const MAX_CHARS = 700;

function splitLongText(text) {
  const parts = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(text.length, start + MAX_CHARS);
    if (end < text.length) {
      const breakAt = text.lastIndexOf(" ", end);
      if (breakAt > start + 200) end = breakAt;
    }

    const piece = text.slice(start, end).trim();
    if (piece.length >= 40) parts.push(piece);
    if (end >= text.length) break;
    start = end;
  }

  return parts;
}

/**
 * Quebra o markdown em pedaços pequenos o bastante para um embedding
 * e grandes o bastante para ainda fazer sentido sozinhos.
 * Cada seção (##) vira um ou mais chunks e leva o próprio título.
 */
function chunkMarkdown(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = "Documento";
  const sections = [];
  let buffer = [];

  const flush = () => {
    const content = buffer.join("\n").trim();
    buffer = [];
    if (content.length >= 40) sections.push(content);
  };

  for (const line of lines) {
    if (line.startsWith("# ")) {
      title = line.slice(2).trim() || title;
      continue;
    }
    if (line.startsWith("## ") && buffer.length > 0) {
      flush();
    }
    buffer.push(line);
  }
  flush();

  return {
    title,
    chunks: sections.flatMap((section) =>
      section.length <= MAX_CHARS ? [section] : splitLongText(section)
    ),
  };
}

module.exports = {
  chunkMarkdown,
};
