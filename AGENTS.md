# Project Instructions for AI Agents — Read & Listen

> Canonical instructions for **any** coding agent (Codex, Claude Code, Cursor…). `CLAUDE.md` only imports
> this file. `audiobookshelf-read-listen/AGENTS.md` is a short copy for agents started inside that folder.
> Talk to the owner in **Spanish**; write code, identifiers and committed docs in **English**.

## Project Overview

Self-hosted audiobook + ebook server for a family/home setup, forked from **Audiobookshelf 2.38.0**.
Adds synchronized read-along ("Read & Listen"), EPUB search and **questions answered with citations**
(RAG over a local Ollama, ADR 0002), Alexa skill, custom app icon / display name, playback device
transfer, and the virtual **"Todo"** library (ADR 0001).
Runs on **Windows** in production (tray app `Libros.exe` → `Start-ReadListen.ps1` → `node dist-server/index.js`).

## Repo Layout

```
.
├── AGENTS.md                         ← this file (CLAUDE.md imports it)
├── docs/
│   ├── DEVELOPMENT_PRINCIPLES.md     ← patterns & anti-patterns (from project-starter-template) + §0.5 stack adaptation
│   └── adr/                          ← cross-cutting decisions (NNNN-title.md) — read the index first
├── .agents/skills/development-principles/   ← skill for Codex-style agents
├── .claude/skills/development-principles/   ← same skill for Claude Code
├── audiobookshelf-read-listen/       ← server + Nuxt client (fork of advplyr/audiobookshelf v2.38.0)
│   ├── server/                       ← Node/Express/Sequelize (SQLite)
│   ├── client/                       ← Nuxt 2 / Vue 2 / Tailwind
│   ├── test/                         ← mocha + chai + sinon (test/client/ holds tests of pure client utils)
│   ├── windows-launcher/             ← Libros.cs (launcher source)
│   └── Start-/Update-ReadListen.ps1
├── audiobookshelf-windows-2.38.0/    ← Windows tray app (C#)
└── Logo*.png / Logo.psd              ← branding
```

Never version or upload: `Data/`, `Data-Read-Listen/` (SQLite DB, users, progress, Alexa credentials,
metadata), `node_modules/`, builds, `windows-runtime/` (ffmpeg, sqlite ext), `*.exe`.

## How the app is built and served

- The server runs the **compiled** `dist-server/` (`npm run build:server` = `tsc`). Editing `server/` does
  nothing until it is rebuilt.
- The web UI is the **generated** `client/dist` (`cd client && npm run generate`), served under
  `/audiobookshelf` (`ROUTER_BASE_PATH`). To ship a new UI without stopping the server, put the build in
  `client/dist-prefixed/`; `Start-ReadListen.ps1` swaps it into `client/dist` on next start and keeps the
  previous one as `client/dist-root-<guid>`.
- **Updates reach the server PC only through GitHub** (`main` of `UTMVH/read-listen`): the owner runs
  `git pull`, rebuilds server and client, and restarts — see `ACTUALIZAR-CON-GIT.md`. Anything that
  changes build steps must update that guide. The old `Update-ReadListen.ps1` (diff against upstream) is
  retired; upstream Audiobookshelf releases are merged in the repo on a branch + PR.
- `WindowsSettings.json` is machine-specific and not versioned; the launcher creates defaults.

## Quick Commands (from `audiobookshelf-read-listen/`)

| Command | What |
|---|---|
| `npm run dev` | Server in dev mode (nodemon) |
| `npm test` | `tsc` build + mocha over `dist-server/test` |
| `npx mocha test/server/<path>.test.js` | One test file, straight from source |
| `npx mocha test/client/<file>.test.js` | Tests of pure client utils (run from this folder) |
| `npx eslint server test` | Lint |
| `cd client && npm run generate` | Build the web UI |

The `node_modules` in the owner's folder are a **Windows production install** (no devDependencies,
Windows sqlite binary). To run tests elsewhere, copy the code without `node_modules`/`client` and run
`npm ci` there. Never commit `node_modules`.

## Feature notes

### Virtual "Todo" library (ADR 0001)
Id `all-books` (`client/plugins/constants.js` → `Constants.AllBooksLibraryId`), never persisted, **read-only**
(`LibraryController.middleware` returns 404 on writes). Server queries take `library.bookLibraryIds ?? library.id`.
Keep that pattern when touching or merging query helpers. Collections/playlists created from "Todo" go to the
real library of the selected items.

### EPUB search and answers (ADR 0002)
- **Ollama must be local** (`127.0.0.1`/`localhost`); book text never leaves the server PC. Do not add cloud LLMs
  without an ADR and the owner's explicit approval.
- Indexing: `server/managers/EpubSearchManager.js` (embeddings, `qwen3-embedding:0.6b`) + `server/utils/epubSearchText.js`
  (104-word fragments, step 52, word positions per spine section).
- Answers: `server/utils/epubAnswer.js` + `server/controllers/EpubAnswerController.js`, NDJSON stream
  (`sources` → `token`* → `done` | `status` | `error`). Chat model in `ServerSettings.epubAnswerModel`
  (default `qwen3:4b`, admin setting).
- Client: `components/controls/EpubAnswer.vue` (no `v-html`; citations are buttons), `utils/epubAnswerStream.js`,
  `utils/epubPassageLocator.js` (tolerant locate → never falls back to the chapter start).
- Tests use a **fake Ollama HTTP server**; do not require a real Ollama in tests.

## Development Principles (required reading)

Full source: `docs/DEVELOPMENT_PRINCIPLES.md` (skill: `development-principles`). §0.5 maps the
Laravel-oriented rules of the starter template to this stack.

### Core philosophy

- Ambiguous request → **ask before coding**. Propose 2 options with trade-offs and a recommendation.
- Before creating a helper, search for an existing one (`server/utils/`, `server/utils/queries/`,
  `client/utils`, `client/mixins`, `client/store`). Extend, do not duplicate.
- Non-obvious decision → ADR in `docs/adr/` (and add it to `docs/adr/README.md`). Comments explain **why**.
- **Fork hygiene:** keep upstream diffs small; prefer new files over rewriting upstream ones.
- **Line endings:** many files are CRLF (Windows author). Preserve each file's line endings; never reformat a whole file.

### Prohibited anti-patterns (adapted)

Stop and warn if any applies:

1. Business logic in a controller (put it in `server/utils/*`, `server/utils/queries/*`, `server/managers/*`).
2. Business logic in Vue templates (use computed / store getters / `client/utils`).
3. Raw SQL in a controller. Raw SQL lives in a query module with bound replacements — never string concatenation of user input.
4. Recurring heavy calculations that could be persisted or cached — and every cache documents its invalidation.
5. Public functions over ~30 lines / new files over ~200 lines without a reason.
6. Tests omitted "because it's trivial". Every new server behavior gets a mocha test (happy path + authorization + validation).
7. `console.log` debugging left in committed server code (use `Logger`).
8. Repeated magic strings → `client/plugins/constants.js` (`$constants`) or a server module export.
9. Endpoints without an authorization check (`LibraryController.middleware`, `LibraryItemController.middleware`, `user.checkCanAccess*`). The UI hiding a button is not authorization.
10. Endpoints without input validation (`400` on bad input).
11. Listings without pagination.
12. Arrays with thousands of ids in `WHERE … IN` (use joins/includes).
13. Relationships loaded in loops (N+1).
14. Sensitive data in logs or committed files (tokens, passwords, Alexa credentials, `Data/`).
15. Non-English identifiers or non-English committed docs. **User-facing text** goes through `client/strings/es.json` **and** `en-us.json` (add every key to both).
16. Write operations allowed on the virtual `all-books` library.
17. Rendering model/LLM output or user input with `v-html`.

### Checklist before closing a task

- [ ] Thin controller; logic in a utils/query/manager module?
- [ ] mocha tests for happy path, validation and authorization — passing (`npm test`)?
- [ ] Lint clean (`npx eslint server test`)?
- [ ] Client builds (`cd client && npm run generate`) if the UI changed?
- [ ] Authorization enforced server-side for every new/changed route?
- [ ] New user-facing strings in both `es.json` and `en-us.json`?
- [ ] No magic strings duplicated; constants reused?
- [ ] Non-obvious decision recorded in `docs/adr/` (+ index)?
- [ ] Build/run steps changed? Update `ACTUALIZAR-CON-GIT.md`.
- [ ] No debug logs, commented code, or TODOs without context?
- [ ] Upstream diff kept minimal; line endings preserved?

## Commits (Conventional Commits)

`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`. Work on a branch, small focused commits.
