# Standard GraphRAG and FastGraphRAG

Provide a persisted admin setting selecting the existing vector search, Standard GraphRAG or
FastGraphRAG. Execute the pinned official Microsoft pipelines using local Ollama only. Keep each
book/method/model index separate under the configured EPUB index directory. Preserve source passage
locations and all user access restrictions. Index in a resumable background queue, expose runtime/
queue/error status and retain vector retrieval while a graph is not ready. Never label fallback
results as graph-derived. No reindex of unchanged vector files is required when switching methods.

Show estimated remaining processing time for the active EPUB and the full authorized queue,
plus a per-book average and actual elapsed processing time. Learn from completed local books,
scale by text size, persist timing history across restarts, keep methods/models separate, exclude
failed jobs and pause time, and display a calculating state when observations are insufficient.
