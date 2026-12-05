# 0006 — Independent embedding, graph-indexing and answering models

- Status: Accepted
- Date: 2026-11-30

## Context

The owner selected `qwen3-embedding:4b` for embeddings, `qwen3:8b` with thinking disabled for
FastGraphRAG indexing, and `gpt-oss:20b` or another web-selected model for final answers and citation
reasoning. Previously the answer setting also controlled graph extraction, invalidating graphs
and scheduling work whenever the web answer model changed.

## Decision

- Centralize model names/validation in `server/utils/epubModels.js`. Default embeddings use
  `qwen3-embedding:4b` with the existing normalized 256-dimensional format. The same model is used
  for passages, catalog metadata, graph vectors and query embeddings. A model-name change invalidates
  the base signature and queues the normal upgrade backfill; incompatible old vectors are never read.
- Both graph methods use the independent server indexing model, default `qwen3:8b`. Python already
  sends `think: false` for Qwen indexing. `ABS_EPUB_EMBEDDING_MODEL` and `ABS_EPUB_GRAPH_MODEL` are
  optional validated server-only overrides, requiring restart; neither is changed by the web selector.
- The existing admin-only `epubAnswerModel` web setting controls only answer generation. New or
  missing settings default to `gpt-oss:20b`; existing explicit model choices are preserved. Updating
  this setting neither schedules nor interrupts graph work. Graph signatures, cached graphs and
  timing profiles use the indexing model, not the answer model. Prior graph indices remain on disk;
  switching embeddings can require a fresh graph signature, independently of answer-model changes.
- Status exposes the active embedding/indexing model names for display. Local installed-model
  discovery, settings authorization and model-name validation remain unchanged.
- Settings label only the actual backend method as current. Unsaved selector drafts do not hide
  that method's graph queue/ETA. Embedding preparation and graph indexing are shown separately;
  graph-stage estimates exclude the preceding embedding work. An embedding backlog displays an
  explicit graph-waiting message, and the base-stage title respects library access restrictions.
- Answer generation reads `/api/show` thinking controls without sending book text or loading a model.
  Cache metadata for five minutes per endpoint/model with at most 32 entries. Prefer medium named
  thinking, otherwise supported boolean/default controls. Older endpoints fall back to known GPT-OSS,
  Qwen3 and DeepSeek controls, or defer to the model default. Never force `think: false` on GPT-OSS.
- Thinking-capable or unknown legacy answer models receive 4,096 generated tokens and a 16,384-token
  context so reasoning does not compete with the previous 700-token response cap. Explicitly
  non-thinking models retain 700 tokens and the existing 4,096/8,192 context policy. Only final answer
  content is streamed; native thinking fields and legacy reasoning tags are excluded. A reasoning-only
  completion is reported as an error rather than a successful empty answer. Reasoning is not a
  guarantee of correct attribution or citations; original-text evidence and context-window rules remain.

## Consequences

The switch from 0.6b to 4b embeddings requires one base-vector rebuild and corresponding graph-vector
invalidation. Preserve the owner's paused queue; do not start a bulk rebuild as part of configuration.
Changing only the answer model subsequently reuses those indices. Larger embedding/answer models and
reasoning contexts may use more memory and take longer to load or generate; Ollama manages placement.
Book text remains local. No new model downloads, cloud providers or GPU training are introduced.

Tests cover role defaults/overrides, embedding requests/signatures, graph reuse across answer changes,
Fast job snapshots, admin settings side effects, thinking controls/cache expiry, final-only streaming
and exhausted reasoning budgets. Official graph pipelines continue to use mocked LLMs for tests.
