# Plan

Use live graph status as the authoritative current method with a saved-setting fallback. Add pure
client helpers for labels/stage visibility and have the actual settings component render graph
status independently of its local draft. Refresh status immediately after saving. Name the embedding
stage explicitly, include its authorized active title and show why graphs are waiting. Preserve the
existing method/model-specific timing backend without new estimates or indexing changes.

Verify pure client state cases, real Vue template rendering for stale settings and unsaved drafts,
server title authorization/cleanup, lint, full server tests and client generation. Component tests
live under client/test so server-only environments do not require Vue build dependencies.
