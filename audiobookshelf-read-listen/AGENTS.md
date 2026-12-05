# AGENTS.md — audiobookshelf-read-listen

This folder is the server + web client of **Read & Listen** (fork of Audiobookshelf 2.38.0).
The full instructions are one level up: **read `../AGENTS.md`, `../docs/DEVELOPMENT_PRINCIPLES.md`
(§0.5 first) and `../docs/adr/` before changing anything.** Talk to the owner in Spanish; code and
committed docs in English.

Essentials, in case the parent files are not available:

- The server runs compiled `dist-server/` (`npm run build:server`); the UI is generated `client/dist`
  (`cd client && npm run generate`), served under `/audiobookshelf`.
- Tests: `npm test` (mocha). Every new server behavior needs tests for happy path, validation and
  authorization. Lint: `npx eslint server test`.
- Thin controllers; logic in `server/utils/*`, `server/utils/queries/*`, `server/managers/*`.
- Authorization is enforced on the server for every route. Never trust the UI.
- User-facing text: add each key to `client/strings/es.json` **and** `client/strings/en-us.json`.
- No magic strings (`client/plugins/constants.js`), no `v-html` with model/user text, no secrets in logs.
- Ollama must stay local (127.0.0.1); no cloud LLMs without an ADR and owner approval.
- Virtual library `all-books` ("Todo") is read-only; queries use `library.bookLibraryIds ?? library.id`.
- Updates reach the server only through GitHub (`../ACTUALIZAR-CON-GIT.md`); keep that guide in sync with build steps.
- Preserve each file's line endings (many are CRLF). Never commit `node_modules`, `Data/`, builds or binaries.
