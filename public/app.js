const suggestions = [
  "Se eu desligar o notebook o atendimento para?",
  "Qual é o plano mais barato?",
  "Consigo o dinheiro de volta depois de duas semanas?",
  "Vocês disparam mensagem para uma lista de contatos?",
  "Em quanto tempo o número começa a responder?",
];

const messages = document.querySelector("#messages");
const askForm = document.querySelector("#ask-form");
const questionInput = document.querySelector("#question");
const askButton = document.querySelector("#ask-button");
const statusBox = document.querySelector("#status");
const retrievalBox = document.querySelector("#retrieval");
const retrievalEmpty = document.querySelector("#retrieval-empty");
const sourcesList = document.querySelector("#sources");
const documentsList = document.querySelector("#documents");
const docForm = document.querySelector("#doc-form");
const docFeedback = document.querySelector("#doc-feedback");
const suggestionBox = document.querySelector("#suggestions");

function addMessage(text, role) {
  const bubble = document.createElement("article");
  bubble.className = `bubble ${role}`;
  bubble.textContent = text;
  messages.appendChild(bubble);
  messages.scrollTop = messages.scrollHeight;
}

function percent(similarity) {
  return Math.max(0, Math.min(100, Math.round(similarity * 100)));
}

async function readJson(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || "A consulta falhou.");
  }
  return body;
}

function renderStatus(health) {
  if (!health.ok) {
    statusBox.className = "status bad";
    statusBox.textContent = health.error;
    return;
  }

  const database = health.database.connected ? "Postgres no ar" : "Postgres fora";
  const key = health.hasApiKey ? "chave configurada" : "falta a chave de IA";
  statusBox.className = health.hasApiKey ? "status ok" : "status bad";
  statusBox.innerHTML = `<strong>${database}</strong>${health.database.documents} documentos · ${health.database.chunks} trechos<br>${health.provider} · ${key}`;
}

function addPair(list, label, value) {
  const term = document.createElement("dt");
  term.textContent = label;
  const description = document.createElement("dd");
  description.textContent = value;
  list.append(term, description);
}

function renderRetrieval(result) {
  retrievalEmpty.hidden = true;
  retrievalBox.hidden = false;
  retrievalBox.replaceChildren();

  const preview = (result.retrieval.embeddingPreview || [])
    .map((value) => Number(value).toFixed(4))
    .join(", ");

  addPair(retrievalBox, "Embedding", result.retrieval.embeddingModel);
  addPair(retrievalBox, "Resposta", result.retrieval.chatModel);
  addPair(retrievalBox, "Dimensões", String(result.retrieval.dimensions));
  addPair(retrievalBox, "Prévia", `[${preview}, …]`);
  addPair(retrievalBox, "Limiar", String(result.retrieval.threshold));
  addPair(retrievalBox, "Tempo", `${result.retrieval.durationMs} ms`);
  addPair(
    retrievalBox,
    "Contexto",
    result.grounded ? "usado na resposta" : "nenhum trecho passou do limiar"
  );

  sourcesList.replaceChildren();
  for (const source of result.candidates || []) {
    const item = document.createElement("li");
    if (!source.accepted) item.className = "rejected";

    const top = document.createElement("div");
    top.className = "source-top";
    const title = document.createElement("strong");
    title.textContent = source.title;
    const score = document.createElement("span");
    score.className = "score";
    score.textContent = Number(source.similarity).toFixed(2);
    top.append(title, score);

    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("span");
    fill.style.width = `${percent(source.similarity)}%`;
    bar.append(fill);

    const excerpt = document.createElement("div");
    excerpt.className = "excerpt";
    const decision = source.accepted ? "Entrou no prompt. " : "Ficou de fora do prompt. ";
    excerpt.textContent = decision + source.excerpt;

    item.append(top, bar, excerpt);
    sourcesList.append(item);
  }
}

function renderDocuments(documents) {
  documentsList.replaceChildren();
  if (!documents.length) {
    const empty = document.createElement("li");
    empty.textContent = "Nenhum documento indexado. Rode npm run ingest.";
    documentsList.append(empty);
    return;
  }

  for (const item of documents) {
    const row = document.createElement("li");
    const top = document.createElement("div");
    top.className = "doc-top";
    const title = document.createElement("strong");
    title.textContent = item.title;
    const count = document.createElement("span");
    count.textContent = `${item.chunks} trechos`;
    top.append(title, count);
    const source = document.createElement("small");
    source.textContent = item.source;
    row.append(top, source);
    documentsList.append(row);
  }
}

async function refresh() {
  const [healthResponse, documentsResponse] = await Promise.all([
    fetch("/api/health"),
    fetch("/api/documents"),
  ]);
  renderStatus(await healthResponse.json());
  if (documentsResponse.ok) {
    const body = await documentsResponse.json();
    renderDocuments(body.documents || []);
  }
}

askForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (question.length < 2) return;

  addMessage(question, "user");
  askButton.disabled = true;
  try {
    const result = await readJson(
      await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      })
    );
    addMessage(result.answer, "bot");
    renderRetrieval(result);
    questionInput.value = "";
  } catch (error) {
    addMessage(error.message, "bot");
  } finally {
    askButton.disabled = false;
  }
});

docForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  docFeedback.textContent = "Gerando embeddings…";
  try {
    const saved = await readJson(
      await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: document.querySelector("#title").value,
          content: document.querySelector("#content").value,
        }),
      })
    );
    docFeedback.textContent = `${saved.title} entrou na base com ${saved.chunks} trechos.`;
    docForm.reset();
    await refresh();
  } catch (error) {
    docFeedback.textContent = error.message;
  }
});

document.querySelector("#reindex").addEventListener("click", async () => {
  docFeedback.textContent = "Lendo a pasta knowledge/base…";
  try {
    const result = await readJson(await fetch("/api/ingest", { method: "POST" }));
    docFeedback.textContent = `${result.documents.length} arquivos reindexados.`;
    await refresh();
  } catch (error) {
    docFeedback.textContent = error.message;
  }
});

for (const suggestion of suggestions) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = suggestion;
  button.addEventListener("click", () => {
    questionInput.value = suggestion;
    questionInput.focus();
  });
  suggestionBox.appendChild(button);
}

addMessage(
  "Pode perguntar como um cliente perguntaria no WhatsApp. O painel da direita mostra o que o banco vetorial recuperou antes da resposta.",
  "bot"
);

refresh().catch((error) => {
  statusBox.className = "status bad";
  statusBox.textContent = error.message;
});
