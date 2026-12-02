# RobôZap — atendimento no WhatsApp com banco vetorial e RAG

Assistente de atendimento do RobôZap. O cliente pergunta em linguagem natural, no painel web ou no WhatsApp. A aplicação transforma a pergunta em embedding, busca os trechos mais parecidos no PostgreSQL com pgvector e só então pede para um modelo de linguagem escrever a resposta usando esse contexto.

Este repositório evolui o chatbot de WhatsApp que antes respondia por palavra-chave (`oi`, `menu`, saudação). O fluxo de mensagem privada, QR Code e simulação de digitação continua. A decisão da resposta passou a ser recuperação semântica mais geração.

## Objetivo

Atender dúvidas reais de um cliente do RobôZap — planos, instalação, funcionamento e cancelamento — sem deixar o modelo inventar preço, prazo ou regra que não esteja na base.

## Tecnologias

- Node.js e Express, para a API e o painel
- whatsapp-web.js, para o canal de WhatsApp
- PostgreSQL 16 com a extensão pgvector, como banco vetorial
- Groq (`qwen/qwen3.8-27b`), para escrever a resposta. Gemini e OpenAI continuam disponíveis pelo `AI_PROVIDER`
- `multilingual-e5-base`, rodando na própria máquina, para transformar texto em vetor. A chave da Groq usada aqui não libera modelo de embedding
- n8n, como porta de entrada extra da mesma API de RAG

## Como o RAG funciona

1. Os markdowns de `knowledge/base` são fatiados em trechos.
2. Cada trecho vira um vetor de 768 dimensões e é gravado na tabela `chunks`.
3. A pergunta do usuário também vira um vetor, com o mesmo modelo.
4. O pgvector ordena os trechos pela distância de cosseno (`<=>`). A similaridade exibida é `1 - distância`. Os vetores têm 768 dimensões e são normalizados antes de gravar.
5. Só os trechos acima do limiar entram no prompt. Se nenhum passar, a aplicação recusa a resposta em vez de inventar.
6. O modelo recebe esse contexto e devolve um texto curto, no tom de uma conversa de WhatsApp.

O painel mostra a prévia do embedding, o limiar e a lista de trechos, inclusive os que ficaram de fora. Isso deixa o fluxo visível na demonstração.

## Como executar

Pré-requisitos: Node.js 20 ou superior, Docker e uma chave de API.

```bash
cp .env.example .env
```

O padrão usa a Groq para a resposta e um modelo local para o embedding. Cole a chave em `GROQ_API_KEY`. Ela é criada em [console.groq.com/keys](https://console.groq.com/keys). Gemini e OpenAI também funcionam: mude `AI_PROVIDER` e `EMBEDDING_PROVIDER` e preencha a chave correspondente. O arquivo `.env` fica fora do Git. A primeira indexação baixa o modelo de embedding e pode levar alguns minutos.

```bash
npm install
npm run db:up
npm run ingest
npm start
```

Abra http://localhost:3000.

O banco pedido no trabalho é o Supabase (`NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). A chave publicável alcança a API, mas não cria tabela nem habilita o pgvector. Enquanto a secret key ou a URI do Postgres não entra no `.env`, a busca vetorial continua no Postgres local da porta 5433.

`npm run db:up` sobe dois containers:

- Postgres com pgvector em `localhost:5433`
- n8n em http://localhost:5678

Para encerrar: `npm run db:down`.

### WhatsApp

No `.env`, mude `WHATSAPP_ENABLED=true` e rode `npm start` de novo. Escaneie o QR Code do terminal com o WhatsApp em Aparelhos conectados. Mensagens de grupo são ignoradas. Uma saudação (`oi`, `bom dia`) recebe as boas-vindas. Qualquer outra frase passa pelo mesmo RAG do painel.

### Conferir o banco

```bash
docker exec -it chatbot-pgvector psql -U chatbot -d chatbot
```

```sql
SELECT title, chunk_index, left(content, 80)
FROM chunks c
JOIN documents d ON d.id = c.document_id
ORDER BY title, chunk_index;
```

A coluna `embedding` é do tipo `vector(768)`. A busca que a aplicação faz é equivalente a:

```sql
SELECT content, 1 - (embedding <=> '[/* vetor da pergunta */]') AS similaridade
FROM chunks
ORDER BY embedding <=> '[/* vetor da pergunta */]'
LIMIT 4;
```

## n8n

O arquivo `n8n/workflow-rag.json` é um fluxo de três passos: recebe um POST, chama `http://host.docker.internal:3000/api/chat` e devolve a resposta com as fontes.

1. Abra http://localhost:5678 e crie o usuário local.
2. Importe `n8n/workflow-rag.json`.
3. Ative o fluxo.
4. Envie uma pergunta para o webhook de produção:

```bash
curl -X POST http://localhost:5678/webhook/rag \
  -H "Content-Type: application/json" \
  -d '{"question":"qual o valor do plano profissional?"}'
```

O n8n não substitui o banco vetorial. Ele só orquestra a chamada. A recuperação continua no Postgres.

## Perguntas úteis para o vídeo

- "Se eu desligar o notebook o atendimento para?"
- "Qual é o plano mais barato?"
- "Consigo o dinheiro de volta depois de duas semanas?"
- "Vocês disparam mensagem para uma lista de contatos?"
- "Qual a capital da França?" — deve ser recusada, porque não está na base.

No vídeo, mostre o painel com a pergunta, a barra de similaridade e a resposta. Se der tempo, mostre a mesma pergunta no WhatsApp e uma execução do fluxo no n8n.

## O que explicar na arguição

- Embedding: o texto vira uma lista de números que aproxima textos de sentido parecido.
- Busca vetorial: o banco compara a pergunta com os trechos pela distância de cosseno, não por palavra igual.
- RAG: a geração usa os trechos recuperados como contexto e fica proibida de completar com fato que não veio da base.
- Trocar o modelo de embedding exige `npm run ingest` de novo. Vetores de modelos diferentes não são comparáveis, e a API bloqueia a consulta quando percebe essa troca.
- O limiar padrão é 0,78 porque o `multilingual-e5-base` concentra as similaridades nessa faixa. Uma pergunta fora da base fica por volta de 0,71 e é recusada.

## Limitações

A senha do Postgres no `docker-compose.yml` é de desenvolvimento local. A base de exemplo é fictícia (telefones e e-mails com o domínio `exemplo`). Sem a chave de IA o painel abre, mas a indexação e a consulta não rodam, porque o embedding também depende do modelo.
