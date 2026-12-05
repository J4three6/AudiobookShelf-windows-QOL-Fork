# Parallel GPU indexing

Use two existing local NVIDIA GPUs to process different books concurrently in base embeddings,
catalog metadata embeddings and Standard/FastGraphRAG. Keep independent embedding/indexing/answer
model roles, durable queues, pause/resume, original citations and authorized status filtering.
No index schema changes or mandatory rebuilds. All machine artifacts stay in the index root.

Acceptance: two unique book claims/endpoints; both abort cleanly on pause/query; single queue writer;
partial outputs never published; completed indices retained; lifecycle never kills an unrelated port;
per-worker graph timers and total parallel ETA; settings display both GPU jobs.

See `docs/adr/0007-parallel-local-gpu-indexing.md` and the update guide for setup and limitations.
