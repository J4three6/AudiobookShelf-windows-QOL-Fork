# Plan

Reuse EpubSearchManager's local Ollama transport for GET /api/tags with a five-second timeout.
Add an authenticated admin-only GET /api/ebook-search/models endpoint. Populate a native select in
EpubSearchSettings.vue, retaining an unavailable configured name without silently replacing it.
Test local HTTP retrieval and controller access/errors; build the client with translated states.
