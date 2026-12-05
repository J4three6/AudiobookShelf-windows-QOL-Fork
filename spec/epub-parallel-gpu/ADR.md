# Architecture

The accepted cross-cutting decision is [ADR 0007](../../docs/adr/0007-parallel-local-gpu-indexing.md).
Extend existing queue managers with lane state instead of running independent ABS queue writers.
