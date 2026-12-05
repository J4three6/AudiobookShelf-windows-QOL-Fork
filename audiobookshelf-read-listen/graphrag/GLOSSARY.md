# Terms

- **Passage:** original EPUB text with a spine section and word offsets.
- **Text unit:** GraphRAG chunk within an input document; mapped back to passage IDs.
- **Standard:** official LLM-based entity/relationship extraction and community reporting pipeline.
- **Fast:** official NLP/co-occurrence extraction and LLM community reporting pipeline.
- **Graph evidence:** entity, relationship or community relevance used to rank original passages.
- **Fallback:** ordinary vector/lexical retrieval when no graph evidence is available.
- **Signature:** hash covering source, method, model, language and adapter version for invalidation.
