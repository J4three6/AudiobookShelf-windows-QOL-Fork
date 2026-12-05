# EPUB corpus inventory

Provide a double-click Windows batch launcher that recursively counts EPUB words and Unicode
characters without Ollama, GPU usage, book changes or interruption of background graph indexing.
Default to `E:\Libros`, exclude `E:\Libros\indexado`, skip directory links and write aggregate and
per-file JSON/CSV/text reports under `E:\Libros\indexado\recuento-epub`. Retain an error entry for
each unreadable book; never silently include partial counts in totals. No training is performed.

Reuse the existing spine-aware EPUB extractor; reconstruct original word positions without
counting overlapping fragments twice. Define counts over normalized readable text, with one space
between words and a newline between sections. Count punctuation and Unicode code points, exclude
markup and images, and do not equate words with model-specific tokens. Copies/editions at different
paths are separate inputs. Reports contain counts and paths, never the book text.
