# 0007 — Parallel local GPU indexing

- Status: Accepted
- Date: 2026-12-01

## Context

The server has two NVIDIA GPUs with 8 GB VRAM each. A small model fits on one GPU, so a single
Ollama endpoint and serial book queue leave the other GPU idle. Splitting model layers does not
provide independent book throughput. The owner requested both GPUs for embeddings and graphs.

## Decision

- Opt in through machine-local `gpu-workers.json` in the configured index root. Start up to two
  hidden Ollama servers bound to loopback ports and distinct `CUDA_VISIBLE_DEVICES` UUIDs. Share
  existing model files; keep the primary Ollama endpoint for interactive answers and other apps.
- Each dedicated server loads one model and handles one inference request at a time. Run one book
  per GPU, with a single in-process queue and shared claims. Central serialized atomic writes retain
  queue consistency. Catalog metadata batches also use both endpoints. After base embeddings,
  Standard/Fast graph jobs run concurrently; graph-description embeddings use the same job's GPU.
- This extends ADR 0004's single-worker scheduling. It changes neither index signatures nor formats;
  completed indices remain reusable. Official GraphRAG caches retain reusable completed LLM calls
  after interruptions. An unfinished base book restarts from its beginning.
- Interactive requests interrupt all background lanes, await their shutdown, and unload their GPU
  models before primary inference. Application queries use zero keep-alive in this mode; background
  lanes resume after the last query and release of primary models used by the application. This
  chooses indexing throughput over keeping the large answering model permanently resident.
- Each server has a guardian process that terminates its owned process tree when ABS exits. An
  occupied port is never adopted or killed. A failed lane is shown in settings; the other can keep
  working. Restart ABS after fixing the lane. Disabling the config restores legacy scheduling.
- Report active book/progress per GPU, authorized library counts, and graph ETA using a two-slot
  list-scheduling estimate. Track each active book's processing timer independently. Estimates remain
  approximate: GPU speed, CPU NLP stages, model swaps, other applications and cache hits vary.

## Consequences

This improves multi-book throughput, not guaranteed twofold single-book speed. FastGraphRAG's NLP
stages remain on CPU; cap each Python worker's numerical thread pool to limit contention. With one
book left, one GPU may idle. External apps using primary Ollama can still compete for VRAM.

No cloud services, new model downloads, duplicate weight files, or forced reindexing are required.
Configuration and worker logs remain under the existing index root and are never committed.
`Activar-Dos-GPU.bat` detects devices and writes a new config without replacing an edited one.
The normal server/client build and restart workflow still applies.
