# Plan

Centralize validated model defaults and server-only index/embedding overrides. Make GraphRagManager
independent of epubAnswerModel and remove the corresponding graph settings-change side effect.
Update the embedding manager default without changing dimensions. Add a local, bounded thinking
metadata cache and answer-specific request policy. Display role names and explain selector scope
in both UI locales. Validate with fake Ollama, signature/settings tests and the pinned Python runtime;
compile server/client without resuming the paused production queue.
