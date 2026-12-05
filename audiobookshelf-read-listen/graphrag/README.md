# Local GraphRAG worker

This adapter runs Microsoft GraphRAG 3.3.0 Standard and Fast indexing, never a replacement graph
algorithm. Models are called only on the configured loopback Ollama endpoint. Fast uses installed
Spanish/English spaCy models. Runtime dependencies and book artifacts live under the configured
EPUB index directory, not the repository.

The native indexing `/api/chat` adapter uses the independent server model (`qwen3:8b` by default),
an 8,192-token context, 30-minute keep-alive and disabled Qwen thinking. It never uses the web-selected
answer model. Embeddings default to `qwen3-embedding:4b`; final answers default to `gpt-oss:20b` and
use the separate Node answer policy. See ADR 0006 for role configuration and reasoning controls.

`worker.py --index <input.json>` consumes trusted passage records and writes `export.json` next to
the input. Standard groups narrative context up to 600 words; Fast keeps small units. Provenance
maps all graph evidence back to original passage IDs. Node subsequently embeds graph descriptions,
publishes `graph.json` atomically, and uses graph evidence in the passage ranker. Final answers cite
only original EPUB text. `worker.py --probe` verifies the pinned runtime without loading Ollama models.

Run `Install-GraphRAG.ps1 -IndexDirectory E:\Libros\indexado` once with Python 3.12 installed. Use
`python -B -m unittest discover -s graphrag -p 'test_*.py'` for basic tests. To execute both official
pipelines and the local HTTP provider test, set `ABS_RUN_GRAPHRAG_SMOKE=1` and an absolute
`ABS_GRAPHRAG_TEST_DIR` under the index directory first. No real Ollama model is needed for tests.

See the repository update guide and ADR 0004 for queue, fallback, invalidation and deployment policy.

The settings view reports estimated remaining processing time for the active EPUB and its authorized
queue, plus elapsed processing time and a per-book average. Successful measurements are retained
in `graphrag/timings.json` under the configured index directory. Estimates begin after the first
completed book with the selected method/model and scale with text size. Pauses, failed books and
inaccessible libraries are excluded. An overrun returns to the calculating state until the observed
rate can be updated; estimates are not wall-clock completion guarantees.
