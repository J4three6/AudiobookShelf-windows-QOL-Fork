# 0004 — Official GraphRAG indexing with passage-grounded hybrid retrieval

- Status: Accepted
- Date: 2026-11-30

## Context

The owner requested Standard GraphRAG and FastGraphRAG as selectable methods for intelligent EPUB
search. Existing vector/lexical retrieval and deterministic chapter lookup must keep working. Book
text and models remain local, and citations must point to original EPUB words rather than summaries.

## Decision

- Pin the official Microsoft `graphrag==3.3.0` package in a Python 3.12 environment under the existing
  index directory (`E:\Libros\indexado\graphrag-runtime` on the owner's PC). Runtime/source are separate.
  Native Ollama chat requests use an 8,192-token context and 30-minute keep-alive through LiteLLM;
  thinking is disabled where supported, or set to low for GPT-OSS. Metadata lookups share that endpoint.
- `epubSearchMethod` accepts `vector` (backward-compatible default), `standard` and `fast`. Only
  administrators can change it. Saving a graph method queues the catalog; scanner events also queue
  new/modified EPUBs. Graph methods now use an independent indexing model (ADR 0006); changing the
  web answer model does not schedule graph work.
- Python calls the official `build_index(method="standard"|"fast")` pipelines with passage documents.
  Standard groups up to 600 words of narrative context without crossing chapter boundaries; Fast
  uses smaller units. Both retain source IDs, including the final overlapping passage of a chapter.
  It preserves chapter endings, exports entities, relationships and community reports, and maps their
  evidence back to original passage IDs. Fast uses spaCy syntactic parsing with installed Spanish/
  English models; unsupported languages produce a visible failed job and retain vector fallback.
- GraphRAG's final embedding list is empty. Node embeds entity descriptions and community summaries
  with the existing normalized 256-dimensional local embedding model, avoiding a second vector store.
  Retrieval augments semantic/lexical passage scores using entity matches, one-hop relationships and
  community relevance. This is a passage-grounded hybrid retriever over official GraphRAG-built graphs,
  not GraphRAG's native Global/DRIFT answer-generation API.
- Answers continue to receive only original passages, with original section/word offsets. A source
  carries `graphMethod` only if graph evidence affected its score. The UI reports graph-supported
  retrieval or ordinary fallback; exact chapter retrieval remains deterministic.
- Durable graph jobs live in `graphrag/queue.json` under the configured index root. Index locations
  are hashed and separated by source, method, source signature, indexing model, language and adapter
  version. Changing methods retains reusable previous graphs and does not rebuild base vectors.
- By default one graph worker runs at once; ADR 0007 adds optional parallel GPU workers. Both run
  behind normal indexing and interactive requests. Pause,
  shutdown and user queries abort the process; the job remains queued and resumes via GraphRAG's
  local LLM cache. `graph.json` is published atomically only after pipeline success and embeddings.
- Query processing reads graphs only for already-authorized books. Queue counts are filtered by
  accessible library, model endpoints are constrained to loopback, and worker output/errors never
  expose book text in browser/server logs. Detailed diagnostics stay in the local index directory.

## Consequences

Time estimates use successful local measurements, grouped by method, chat model, embedding model
and timing schema version. Up to 100 anonymous timing records are stored in `graphrag/timings.json`
under the configured index directory; the most recent 20 matching, authorized records determine
seconds per indexed word. Queue jobs persist their text size and actual processing seconds so
overlapping passages are not counted twice and pauses/restarts do not count as processing time.
Unmeasured book sizes use the observed mean until their base index is ready. Estimates include the
active job once and exclude failed/inaccessible jobs. Before the first successful measurement, or
if a book exceeds the observed budget, remaining time is unknown rather than a fabricated zero.
These are processing-time estimates, not promised completion deadlines; other workloads, cache hits,
model reloads and pauses can change wall-clock completion. No book text enters the timing records.

Graph creation uses substantially more time and disk than passage embeddings; this is not a promise
of universal precision or faster queries. The runtime is shared across books. Standard/Fast results
can be compared by switching methods after each graph is prepared. The previous method remains the
default until the administrator chooses otherwise. Installation is explicit and reproducible through
`graphrag/Install-GraphRAG.ps1`; no cloud key is required. Deployment still uses source commits and
the existing server/client build and restart workflow.

Tests cover method validation/permissions, signatures, durable queue/retry/cancellation, original
passage mapping and both official pipelines with mocked language models. Real Ollama quality and
per-book timings require measurements on the server hardware.
