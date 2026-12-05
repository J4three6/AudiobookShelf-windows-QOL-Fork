# Glossary

- **Lane**: one GPU endpoint and its current book, progress and cancellation state.
- **Guardian**: a child process that ends its owned Ollama tree if ABS disappears.
- **Claim**: in-memory ownership preventing two lanes from taking the same pending book.
- **Makespan**: estimated time until all parallel slots finish, rather than the sum of book durations.
