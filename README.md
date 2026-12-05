# AudiobookShelf-windows-QOL-Fork

Read & Listen (Libros) is a Windows-oriented fork of [Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0). It adds synchronized EPUB narration, a compact audiobook player, local EPUB search and answers, a unified library, and Windows tray controls.

See [CHANGELOG.md](CHANGELOG.md) for changes from v2.38.0. The application source and its [GPL-3.0 license](audiobookshelf-read-listen/LICENSE) are in the application directory. The original Windows packaging is available from [audiobookshelf-windows v2.38.0](https://github.com/mikiher/audiobookshelf-windows/releases/tag/v2.38.0). The custom launcher source is in [windows-launcher](audiobookshelf-read-listen/windows-launcher).

## Building on Windows

Build the server with `npm ci` and `npm run build:server` in `audiobookshelf-read-listen`. In its `client` subdirectory, install dependencies with `npm ci` and build the web client with `npm run generate`. The tray scripts expect the separately supplied Windows runtime files. See the build and rollback sections of [ACTUALIZAR-CON-GIT.md](ACTUALIZAR-CON-GIT.md). Its remote URL and one-click publishing workflow describe the original development repository.

Local EPUB semantic search and answers require Ollama. GraphRAG is optional and has [its own setup instructions](audiobookshelf-read-listen/graphrag/README.md).
