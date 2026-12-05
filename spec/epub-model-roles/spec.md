# Independent EPUB model roles

Use qwen3-embedding:4b for all embeddings and qwen3:8b with thinking disabled for graph indexing.
The existing web model selector exclusively chooses the final answering/citation-reasoning model,
defaulting new settings to gpt-oss:20b while preserving explicit saved choices. Answer-model changes
must not schedule, interrupt or invalidate graph work. Apply this separation to both graph methods
and vector search; retain authorization, local-only processing and the existing indexing pause.

Expose role names in settings. Support native thinking controls for answer models, reserve adequate
generation context/budget, stream only the final answer and report reasoning-only exhaustion. Keep
existing stored indices; invalidate incompatible embedding signatures instead of mixing vector spaces.
