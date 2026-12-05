# Changelog

## AudiobookShelf-windows-QOL-Fork · 2026-12-05

Changes in Read & Listen (Libros) relative to [Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0). The Windows packaging reference is [audiobookshelf-windows v2.38.0](https://github.com/mikiher/audiobookshelf-windows/releases/tag/v2.38.0).

### Audiobook player and Read & Listen

- Pair EPUBs with narrated audiobooks and follow playback with synchronized sentence and word highlights.
- Choose among available narrations. Start listening from the current page or a synchronized search result, and follow the narration across pages.
- Customize word and sentence colors or derive highlight and player colors from the cover.
- Transfer playback between connected web players on the same account, with acceptance on the destination device.
- Collapse the audiobook player from the arrow beside Close. The compact strip keeps the progress track, previous and next chapter, skip back and forward, and play/pause.
- Keep transport buttons centered independently of the overlaid arrow and Close controls. Add 9 px of separation below the progress track.
- Respect the chapter/full-book track preference in either player mode. Size the web content, navigation rail, and EPUB reader using the player's measured height.
- Enable chapter track and automatic colors by default. Continue honoring saved browser preferences.

### EPUB reader

- Add a toggleable, 3 px chapter progress bar at the bottom of the reader, above the player when present. It follows Light, Dark, and Sepia themes and is enabled by default.
- Default to 150% font scale and 150% line spacing. Preserve saved typography settings.
- Add monochrome SVG inversion, text-stroke and typography controls, responsive page navigation, and narration selection.
- Detect EPUB file updates during scans so changed books can be reprocessed.

### Search and answers

- Search across accessible libraries. Find EPUB text literally or by meaning, including matches from book metadata and passages, and open results at the relevant location.
- Ask questions about an EPUB through local Ollama. Stream answers with clickable citations that open the cited passage.
- Expand answer context around each cited passage, merge overlapping windows, preserve narrative order, and apply context limits.
- Support passage-vector search and Standard/Fast GraphRAG pipelines, with graph evidence linked back to source passages.
- Select separate local models for embeddings, graph indexing, and answers. Show installed models, the selected method, indexing stages, and queue progress and estimates.
- Offer optional parallel indexing with two NVIDIA GPUs. Keep per-worker status, handle cancellation, retain the queue, and give interactive answers priority for GPU memory.
- Add a CPU-only EPUB inventory tool for word and character counts, with text, CSV, and JSON summaries.

### Libraries and integrations

- Add the read-only virtual **Todo** library, aggregating accessible books across libraries and available as the default landing view.
- Respect library and tag permissions in the aggregate. Keep collections and playlists attached to the real source library.
- Add an Alexa integration with account linking, catalog access, and chapter support, plus status and pairing in the Windows tray.

### Windows, branding, and maintenance

- Add the **Libros** tray launcher and source scripts for background startup, graceful shutdown, and restarting the server from one menu entry.
- Support a configurable port and staged web builds, keeping a backup of the previous web build when switching.
- Add configurable server branding, including display name and app icon, plus PWA icon and caching updates.
- Document the GitHub update and rollback workflow, add the internal one-click change synchronization tooling, and add regression coverage for search, indexing, GPU scheduling, aggregate library access, and release tooling.
