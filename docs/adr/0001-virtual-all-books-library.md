# 0001 — Virtual "Todo" library (all books the user can access)

- **Status:** Accepted
- **Date:** 2026-11-24

## Context

Users with several book libraries wanted one place ("Todo") that shows every book they can access,
with the full Home page (Continue Listening, Recently Added, Continue Series, Discover…) and every
sub-section (Series, Library, Collections, Authors, Narrators, Stats) — each one limited to what that
specific user is allowed to see (accessible libraries, explicit content, tag allow/block lists).

Requested navigation order: **Home, Series, Library, Collections, Playlists, Authors, Narrators, Stats**.

## Decision

A **virtual library** with fixed id `all-books`, never persisted.

- `server/utils/queries/allBooksLibrary.js`
  - `info`: old-JSON library shape (`virtual: true`, `mediaType: 'book'`, name `Todo`) prepended to
    `GET /api/libraries?virtual=1` when the user has at least one book library.
  - `forUser(user)`: builds a library-like object with `bookLibraryIds` = accessible book libraries.
  - `summarize(library, user)`: filter data, stats and narrators aggregated in one pass over the
    user-visible books (upstream versions use raw SQL bound to one library id).
- Existing queries accept `library.bookLibraryIds ?? library.id`; Sequelize turns the array into
  `IN (...)`, so per-library code paths are reused instead of duplicated.
- `LibraryController.middleware` only allows **GET** on read routes for `all-books`
  (items, series, collections, playlists, personalized, filterdata, stats, authors, narrators).
  Any write (scan, PATCH, DELETE, remove issues…) returns `404`.
- Client: `Constants.AllBooksLibraryId`, getter `libraries/getIsAllBooksLibrary`. Collections and
  playlists are still per real library: when creating/adding from "Todo" the client uses the
  library of the selected items (`libraries/getTargetLibraryIdForItems`) and refuses mixed selections.
- Stats for "Todo" are visible to every user (only their own accessible books); stats of real
  libraries remain admin-only as upstream.

## Consequences

- No schema change, no migration, no data duplication.
- Login defaults to `all-books` when the user can access a book library. Podcast-only users retain
  the first accessible real library. Explicit item links remain valid.
- `summarize` is computed on each request (no cache). Fine for home-server sizes (thousands of
  books). If it becomes slow, add a per-user cache invalidated on library item changes — document
  the invalidation here before doing it.
- Upstream changes to the touched query helpers must keep the `bookLibraryIds ?? id` pattern when merging.
- Tests: `audiobookshelf-read-listen/test/server/utils/queries/allBooksLibrary.test.js`.
