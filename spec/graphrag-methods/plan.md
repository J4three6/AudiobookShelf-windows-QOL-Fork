# Plan

Run official GraphRAG in an isolated Python 3.12 environment under the index directory. Feed EPUB
passages as documents with stable identifiers. Export entity/relationship/community mappings to
those identifiers, then embed graph descriptions using the existing local embedding manager.
Use graph entity/community relevance and one-hop relationships to augment the existing passage
ranker; final generation continues to cite original EPUB passages, not model-created summaries.

Node owns queue persistence, signatures, authorization, process cancellation and scheduling. Python
owns official standard/fast graph extraction and community generation. Fast uses language-appropriate
spaCy models for Spanish/English. Model or EPUB changes invalidate only the relevant graph signature.
