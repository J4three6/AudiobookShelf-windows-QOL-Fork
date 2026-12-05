# 0002 — EPUB questions answered with RAG (local Ollama) and clickable citations

- **Status:** Accepted
- **Date:** 2026-11-25

## Context

The "meaning" search over EPUBs (`server/managers/EpubSearchManager.js`) embedded 104-word fragments
with a local Ollama embedding model and returned ranked passages. Users wanted an **answer** in prose,
not a list of passages, with citations that open the reader on the cited paragraph. Opening a passage
was also unreliable: the reader matched the first 7 words exactly and, on any difference, jumped to
the start of the chapter.

## Decision

- **Retrieval** uses embeddings + lexical evidence for event searches. Explicit chapter questions
  retrieve that chapter directly rather than ranking unrelated chapters by semantic similarity.
  NCX and EPUB 3 navigation (including anchors within a spine document) supply chapter labels;
  headings are the fallback. All readable spine text is indexed in overlapping 104-word fragments.
  Chapter labels also participate in embeddings. Index format 4 automatically queues an upgrade
  once, using the configured index directory and retaining the existing queue/pause behavior.
- Up to 12 passages become numbered sources, keeping their EPUB location (`fileId`, spine
  `section`, word `start`). Chapter answers merge overlapping fragments into contiguous 300-word
  sources, up to 3,600 words, using an 8,192-token context (ordinary searches retain 4,096).
  Longer chapters receive evenly spaced sources marked as partial; the prompt requires disclosing
  that coverage limit. Missing chapter labels return no sources instead of unrelated chapters.
- **Generation with a local Ollama chat model** (`/api/chat`, default `qwen3:4b`, configurable by an
  admin in *Settings → EPUB search*, stored as `ServerSettings.epubAnswerModel`). Nothing leaves the
  server PC, consistent with the existing "local Ollama only" rule. The prompt allows answering only
  from the sources and requires `[n]` citations; `extractCitations` drops numbers that do not exist.
- **Installed model selector:** settings read names from local Ollama `GET /api/tags` through
  admin-only `GET /api/ebook-search/models`. The list is uncached and refreshable, with a five-second
  timeout. Listing never loads a model. A missing configured model is retained visibly without
  silently replacing it; save uses the existing server-settings endpoint. All installed models
  are listed, including embedding models, matching the user's Ollama inventory.
- **Streaming NDJSON** (`server/utils/epubAnswer.js`, `server/controllers/EpubAnswerController.js`):
  events `sources` → `token`* → `done` (or `status` / `error`). CPU-only models take tens of seconds;
  streaming shows text after 1–2 s. `<think>` blocks are filtered. Client disconnect aborts Ollama.
  Background indexing is paused while an answer is generated (`EpubSearch.holdIndexing()`).
- **Endpoints:** `POST /api/ebook-search/answer` (all books the user can access) and
  `POST /api/items/:id/ebook-answer/:fileid?` (one EPUB). The latter is a read-only POST, allowed
  without update permission (`READ_ONLY_POST_ROUTES` in `LibraryItemController`).
- **Client:** `components/controls/EpubAnswer.vue` renders paragraphs with `[n]` as buttons (no
  `v-html`) and a *Sources* list (cited first). Used by `/search?mode=semantic` ("Preguntar") and the
  reader's search panel. `utils/epubAnswerStream.js` reads the stream with `fetch` (axios buffers).
- **Locating the passage:** `client/utils/epubPassageLocator.js` compares words ignoring case, accents
  and punctuation, slides 7- and 4-word windows along the passage, picks the match nearest to the
  indexed position, and otherwise falls back to that position — never to the chapter start. The whole
  passage is highlighted.

## Consequences

Model roles and answer reasoning budgets are now independent under ADR
[0006](0006-independent-epub-model-roles.md): embeddings default to qwen3-embedding:4b, graph
indexing to qwen3:8b, and new answer settings to gpt-oss:20b. Existing web selections are preserved.

Narrative answers now expand adjacent original passages and use bounded, chronological context
windows with an 8,192-token context. See ADR [0005](0005-epub-answer-context-windows.md) for current
context budgets, overlap handling and strict speaker/false-premise instructions. This does not
change the index format or require rebuilding embeddings or graph indices.

- Admin must install the chat model once on the server PC: `ollama pull qwen3:4b` (or set another).
  If missing, the UI says exactly which command to run.
- Answer quality depends on the local model; a bigger model (e.g. `qwen3:8b`) is better but slower.
- The old paginated passage list (`/api/ebook-search/library`, `/api/items/:id/ebook-search`) is kept
  on the server (retrieval reuses its logic) but the UI no longer pages through raw passages.
- Tests: `test/server/utils/epubAnswer.test.js` (fake Ollama server), `test/client/epubPassageLocator.test.js`.
