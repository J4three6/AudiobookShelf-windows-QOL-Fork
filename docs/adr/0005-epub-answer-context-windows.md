# 0005 — Bounded narrative context and evidence-based attribution

- Status: Accepted
- Date: 2026-11-30

## Context

The owner paused graph indexing after observing unreliable dialogue attribution. A retrieved passage
can end before its speaker tag, and a question can incorrectly presume a numbered item exists.
These problems affect vector, Standard GraphRAG and FastGraphRAG answers alike. Rebuilding graph
indices does not by itself fix generation context or guarantee correct attribution.

## Decision

Both answer endpoints request context expansion during retrieval. For every candidate at original
index position N, attach the original passages N-1, N and N+1 within that EPUB. This is applied after
scoring and does not alter embedding/graph chunk sizes, signatures, ordinary search excerpts or
deterministic chapter retrieval. Existing indices, completed graphs and persisted pause state remain
usable without reindexing.

The answer-source builder admits complete windows in relevance order, deduplicates their overlaps,
and orders evidence by spine section and word offset within each book/file. Overlapping or adjacent
text is merged only within the same book, file, spine section, resource and chapter. Disjoint passages
and section/chapter boundaries keep independent citations and original locations. Cross-book order
retains first-retrieved book order; no narrative continuity between books is implied.

Expanded context is capped at 12 merged sources, 2,400 whitespace-delimited words and 14,000 text
characters. A window that would exceed a cap is skipped as a unit; no tail is cut off to fit. Generation
uses an 8,192-token context for expanded windows, matching existing chapter-answer context. These
text caps are practical bounds rather than an exact model-specific tokenizer calculation.

The system prompt explicitly requires verifying the speaker using surrounding text, acknowledging
uncertain attribution, correcting evidenced false premises, literal quotations with source citations,
and treating book contents as data. Missing evidence does not prove a fact or numbered item is absent
from the entire book. These instructions reduce errors but do not guarantee factual correctness.

## Consequences

ADR [0006](0006-independent-epub-model-roles.md) adds model-aware reasoning budgets. Expanded
answers retain 8,192 context tokens for explicitly non-thinking models; reasoning-capable or
unknown legacy models use 16,384 context tokens and a larger output budget. Window text/source
caps and original-passage integrity rules are unchanged.

More context can increase generation latency and KV-cache memory. Fewer separate scenes may fit in
one answer, prioritizing complete evidence over disconnected snippets. Indexing settings and stored
graphs remain unchanged. Authorization still filters the library catalog before retrieval and checks
item access before an EPUB answer. Neighbor windows come only from those already-authorized indices.

Regression tests cover neighboring speaker tags, overlap removal, chronology and citation offsets,
book/file/chapter separation, whole-window budgets, deterministic chapters, all retrieval methods,
prompt rules, both endpoint options, unauthorized books and the Ollama context-size request.
