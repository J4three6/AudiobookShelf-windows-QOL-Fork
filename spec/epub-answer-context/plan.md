# Plan

Add an answer-specific retrieval option; scoring attaches adjacent original passages and the answer
builder selects, merges and orders bounded complete windows. Keep ordinary search and index formats
unchanged. Implement pure context helpers, keep controllers thin, use an 8,192-token generation context
for expanded windows, and extend the existing system prompt. Validate with fake Ollama and direct
retrieval fixtures rather than consuming GPUs or changing the production queue.
