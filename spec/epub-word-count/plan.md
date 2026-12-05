# Plan

Keep this read-only inventory outside the running server. A Node CLI imports the existing EPUB
extractor, processes books sequentially at below-normal CPU priority where supported, and reconstructs
unique text from section word offsets. Persist small reports atomically and return a distinct
partial-failure exit code. The batch launcher uses the Node installation already required by Libros.

No tokenizer/model download or training setup is required. Validate overlap/Unicode semantics,
CLI/path validation, exclusions, unreadable books, empty libraries and report output using Node's
built-in test runner. Smoke-test the actual corpus without restarting or changing indexing state.
