---
name: development-principles
description: Use when reviewing code, designing schemas, implementing features, or before closing a task. Loads full development principles for this project (DB design, architecture, modularity, testing, performance, security, anti-patterns, task-close checklist).
---

Read the file `docs/DEVELOPMENT_PRINCIPLES.md` in the repo root (start with **§0.5 Stack adaptation**: this repo is Node/Express/Sequelize + Nuxt 2, not Laravel), then apply the rules to the current task.

Key sections to emphasize depending on context:

- **Schema / migration work** → Section 1 (DB design: DECIMAL for money, snapshots, audit columns, FK constraints, indexes).
- **Implementing a feature** → Section 3 (architecture layers, thin controllers, one Action per use case, DB::transaction for multi-table ops).
- **Module boundaries / inter-module comms** → Section 3.4 (two-lane rule: Contracts for synchronous results, Events for side-effects only) + Section 4 (no cross-module model imports, shared Core module).
- **Creating a new module or feature** → Section 5.2 (three-file convention: README + ADR + GLOSSARY per module/feature).
- **Writing tests** → Section 6 (Pest, 70% coverage min, 90% for financial modules, `it('readable description')` syntax).
- **Performance** → Section 7 (N+1 = bug, pagination always, queues for heavy ops).
- **Money / dates** → Section 8 (DECIMAL never FLOAT, UTC in DB, Carbon, store currency code + exchange rate).
- **Security** → Section 9 (Policy/Gate on every endpoint, Form Request for all input, rate limiting, no SQL concat).
- **Code review / PR close** → Sections 13 (anti-patterns) + 14 (close checklist) — the adapted list is inlined in AGENTS.md.

After reading the file, confirm to the user which sections are relevant and proceed accordingly.
