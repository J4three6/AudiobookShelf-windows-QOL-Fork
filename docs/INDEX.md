# Project utilities

## EPUB settings

- `server/managers/GraphRagManager.js`: durable per-method graph jobs, cancellation and graph cache.
- `server/utils/graphRag.js`: method enum, invalidation signatures and graph evidence scores.
- `server/utils/graphRagTiming.js`: measured, model-specific book/queue duration estimates and bounded timing history.
- `server/utils/epubContextWindow.js`: answer-only N-1/N/N+1 expansion, chronological overlap merging and complete-window context budgets (ADR 0005).
- `server/utils/epubModels.js`: validated, independent embedding/indexing/answer model defaults and server-only overrides (ADR 0006).
- `server/utils/epubAnswerPolicy.js`: local thinking-capability discovery, bounded metadata cache and generation/context budgets.
- `graphrag/worker.py`: official Standard/Fast index pipelines and original-passage evidence export.

- `EpubSearchManager.listModels()`: installed local Ollama model names, obtained using `/api/tags`.
- `server/controllers/EpubModelController.js`: admin-only, uncached model-list response for settings.
- `client/utils/epubIndexStatus.js`: authoritative current-method labels and embedding/graph stage display. Component regressions: `npx mocha client/test/graphRagSettings.test.cjs` after installing client dependencies.

## Local GPU indexing

- `Activar-Dos-GPU.bat` / `tools/configure-epub-gpus.cjs`: detect two NVIDIA GPUs and create the machine-local `gpu-workers.json` in the index root; restart Libros to apply. Existing configurations are never overwritten.
- `server/managers/OllamaWorkerPool.js`: owned loopback-only Ollama servers, model release and lifecycle.
- `server/utils/ollamaWorkerConfig.js`: worker validation; `ollamaWorkerHost.js`: parent-exit cleanup.
- `server/utils/epubWorkerLanes.js`: independent per-GPU state with shared queue/cache ownership.
- ADR 0007 documents scheduling, query memory priority and compatibility. Tests: `EpubParallelWorkers`, `GraphRagParallelWorkers`, `OllamaWorkerPool`, `ollamaWorkerConfig`, and `graphRagTiming`.

## EPUB corpus inventory

- `Contar-EPUB.bat` / `tools/count-epubs.cjs`: CPU-only EPUB word/character inventory; JSON, CSV and text summaries default to `E:\Libros\indexado\recuento-epub`. Reuses the EPUB reader and removes fragment overlap; no model calls or server restart. Tests: `node --test tools/count-epubs.test.mjs`.

Double-click the batch launcher in the repository root. Optional arguments are `--root "folder"`
and `--output "report-folder"`. Run again to replace the previous reports with current counts.
Keep the launcher beside `tools/` and the application folder; it uses the installed Node runtime
and application dependencies. Exit codes: 0 success, 1 invalid/missing/empty input or report error,
2 some EPUBs unreadable. Counts describe normalized readable text, not model-token counts or
training time; they include separate files for repeated copies or editions. No book text is exported.

## Commit synchronization tooling

- `tools/commit-tools.mjs`: fixed GitHub target, private/generated path guards, source inspection,
  source fingerprints, commit identifiers and validation commands.
- `tools/push-changes.mjs`: resumable source commit, push, PR and policy-respecting merge flow.
- `tools/Push-Changes.ps1`: Windows dependency/authentication bootstrap; `Subir-Cambios.bat`
  is the double-click entry point. See `ACTUALIZAR-CON-GIT.md` and ADR 0003.
- `tools/commit-tools.test.mjs`: run with `node --test tools/commit-tools.test.mjs`.
