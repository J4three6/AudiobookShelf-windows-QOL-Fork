# 0003 — One-click commit synchronization

- Status: Accepted
- Date: 2026-11-26

## Context

The owner wants to commit and push finished local project changes with a double click, correcting
the earlier request for releases. The repository requires a branch and pull request, and excludes
runtime data, book indices, dependencies and compiled binaries.

## Decision

`Subir-Cambios.bat` starts `tools/Push-Changes.ps1`, which bootstraps GitHub CLI and its browser
login once. `tools/push-changes.mjs` checks the exact origin repository, source paths, likely secrets,
Git conflicts and collaborator permissions. It validates server tests, ESLint and a temporary client
build before committing. It creates a sync branch, pushes its commit, opens a PR and requests squash
auto-merge without an administrator bypass. The final output links to the merged commit.

No tags or releases are created. Push explicitly disables follow-tags even if enabled in Git config.
Upstream package versions stay unchanged. No executable, database, book or index is uploaded.
PR notes list changed files and validation; they do not claim an AI semantic review.

Local state in ignored `.commit-local/` resumes interrupted work with the same branch and commit.
A process lock prevents concurrent runs. Remote rejection and required reviews stop the process
without resets, forced pushes or policy bypasses. After ten minutes waiting for merge, the owner
can rerun the launcher to continue. New local edits during a pending push must be resolved first.
GitHub authentication is stored by GitHub CLI, never by the script.

`Subir-Cambios.bat -Check` inspects local candidates without authenticating, installing, committing
or contacting GitHub. Node tests exercise target/path validation, fingerprints, command failures and
the absence of release/tag commands.

Validation directs Workbox's generated worker to a temporary `sw.js` using `ABS_BUILD_SW_DEST`.
The generation hook copies it into the temporary build output; ordinary builds keep their existing
destination. This avoids rewriting tracked `client/static/sw.js` with a random cache revision while
preserving the source-fingerprint guard for genuine edits during validation. `-Validate` runs the
entire local pipeline and fingerprint comparison without authentication, commits or remote writes.

## Consequences

The owner signs in once and needs permissions to push and merge. Required reviews remain a human
step. Existing server/client development dependencies must be installed. All local project changes
are included together, so finish editing before double-clicking the launcher.
