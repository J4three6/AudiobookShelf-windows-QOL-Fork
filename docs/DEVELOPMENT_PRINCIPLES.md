# Development Principles — Instructions for Claude Code

> **Purpose:** This document is **required reading** before generating, modifying, or refactoring any code in this system. The system has a projected lifespan of **5+ years** with multiple integrated modules. Decisions made today will be paid by the team (or yourself) in 2027.

> **Source:** copied from `apscreativas/project-starter-template`. That template targets Laravel + Next.js; this repo is a fork of **Audiobookshelf 2.38.0** (Node 24 + Express + Sequelize/SQLite server, Nuxt 2 + Vue 2 client, mocha/chai/sinon tests). Read section **0.5** for how the Laravel-specific rules translate here.

---

## 0.5. Stack adaptation for this repo (Read & Listen)

| Starter rule (Laravel) | Here |
|---|---|
| Pest tests (§6) | mocha + chai + sinon in `audiobookshelf-read-listen/test/`, in-memory SQLite (`Database.buildModels()`), `it('readable description')` still applies |
| Controller → Action → Model (§3) | Express controllers in `server/controllers/` stay thin; query/business logic lives in `server/utils/queries/*` or `server/managers/*` |
| Policy/Gate on every endpoint (§9.1) | Every route goes through `LibraryController.middleware` / `user.checkCanAccessLibrary*`. **Never** trust the client hiding a button |
| Form Request (§9.2) | Validate `req.body`/`req.query` at the top of the controller method; return `400` with a message |
| Migrations (§1.7) | `server/migrations/` (umzug). Never edit one already released |
| N+1 / pagination (§7) | Same rules. Sequelize `include` instead of per-item queries; listings use `limit`/`page` |
| Localized messages (§10.4) | User-facing text goes through `client/strings/*.json` (`$strings.Key`); add every key to **both** `es.json` and `en-us.json` |
| Magic strings (anti-pattern 12) | Shared ids/values live in `client/plugins/constants.js` (`$constants`) or a server module export |
| Module README/ADR/GLOSSARY (§5.2) | Cross-cutting decisions in `docs/adr/NNNN-*.md` at repo root |
| `DECIMAL` for money (§1.4, §8) | Not applicable (no money) |

**Upstream merges:** this is a fork. Keep diffs against upstream small and localized so future Audiobookshelf releases can be merged. Prefer new files (`server/utils/...`) over rewriting upstream files.

**Line endings:** the original author works on Windows; `.gitattributes` normalizes to LF in the repo. Do not reformat whole files.

---

## 0. General Philosophy (READ FIRST)

### 0.1. Do not generate code quickly just to comply
- If the user's request is ambiguous, **ask before coding**. Do not assume.
- If you detect that the requirement will have future implications (reports, integrations, other modules), **mention it and propose alternatives** before implementing.
- A session that ends with "this works but…" is a failure. If there is a "but", discuss it before closing.

### 0.2. Before writing new code, look for existing code
- **Always** check `docs/INDEX.md` and each module's `README.md` before creating a new helper, trait, service, or method.
- If something already exists that does 80% of what you need, **extend or refactor** — do not duplicate.
- If you are about to duplicate logic "because it's faster", stop and warn the user that you are about to generate technical debt.

### 0.3. Think about the system, not the ticket
- Before implementing, ask yourself: *What other modules will consume this? What reports will be run against this data? What happens when there are 10 million records?*
- Every decision must hold up to the question: *"Will this still make sense in 3 years?"*

### 0.4. Document your decisions
- If you made a non-obvious design decision, record it in the module's `README.md` or in an ADR (`docs/adr/NNNN-title.md`).
- Comments in code explain the **why**, not the **what**. The what is readable from the code.

---

## 1. Database Design

### 1.1. Persist vs Calculate: persisting almost always wins
**Rule:** if a derived value will be queried more than once in its lifetime, store it.

- ❌ BAD: Store `invoice_date` and `credit_days`, calculate `due_date` in every report.
- ✅ GOOD: Store `invoice_date`, `credit_days`, **and** `due_date`. Recalculate automatically via mutator/observer if any component changes.

**Applies to:**
- Derived dates (due dates, next review dates, cut-off dates).
- Totals, subtotals, taxes, discounts on invoices/orders (never recalculate in the report; calculate once on save).
- Derived states (`is_overdue`, `is_active`, `current_status`).
- Accumulated balances in accounts receivable/payable, inventory, etc.

**Acceptable exceptions:** data that changes with every query and is meaningless to cache (e.g., a person's age — calculated from birth date).

### 1.2. Snapshots: capture state at the moment of the transaction
When a module records a business event (invoice, sale, order), **copy the relevant data at that moment**. Do not depend on related tables that will change.

- On an invoice: store `customer_name`, `customer_tax_id`, `customer_address` **within the invoice**, not just `customer_id`. If the customer updates their address tomorrow, the invoice must still show the original address.
- On a sale line: store `product_name`, `product_price`, `product_sku`. The product may change price or be deleted.

### 1.3. Mandatory audit columns on ALL transactional tables
Every table that records business operations must include:

```php
$table->timestamps();                              // created_at, updated_at
$table->softDeletes();                             // deleted_at
$table->foreignId('created_by')->nullable()->constrained('users');
$table->foreignId('updated_by')->nullable()->constrained('users');
$table->foreignId('deleted_by')->nullable()->constrained('users');
```

**Do not worry about adding extra fields for history tracking.** The user prefers this.

### 1.4. Data types: always strict
- **Money:** `DECIMAL(15,4)` or more. **NEVER `FLOAT` or `DOUBLE`.** Floating-point rounding errors are unacceptable in financial systems.
- **Percentages:** `DECIMAL(5,4)` (allows `99.9999%`).
- **Inventory quantities:** `DECIMAL`, not `INTEGER`, unless it is physically impossible to fractionate.
- **Dates:** `DATE`, `DATETIME`, or `TIMESTAMP` as appropriate. Never `VARCHAR`.
- **Booleans:** `BOOLEAN` (or `TINYINT(1)`), never `VARCHAR('YES'/'NO')`.
- **Enums:** prefer a catalog table + FK, not MySQL `ENUM` (enums are inflexible to migrate).

### 1.5. Referential integrity: always active
- Foreign keys with `onDelete` and `onUpdate` explicitly defined.
- `NOT NULL` by default. Justify every nullable column.
- `UNIQUE` and `CHECK` constraints where applicable.
- Indexes on all columns that appear in `WHERE`, `JOIN`, `ORDER BY`. Define composite indexes for frequent queries.

### 1.6. UUIDs for externally exposed entities
If an entity will be referenced by a public URL, external API, or exported/imported between environments, add a `uuid` field with a unique index in addition to the auto-increment `id`. Avoid exposing sequential IDs in URLs (`/invoice/1234` reveals how many invoices you have).

### 1.7. Migrations: clean and irreversible in production
- One migration per logical change. Do not mix "create table X" with "modify table Y".
- **Never edit a migration already executed in production.** If you need to change something, create a new migration. Specifically: if migrations are on the `main` or `prod` branch, they have already been executed by CI/CD; meanwhile they are treated as development and migrations can be edited.
- Every migration must have a functional `down()` when technically possible.
- Migrations **do not carry business logic**. If you need to transform data, use a migration accompanied by an Artisan command.

---

## 2. Logs, Audit, and History (no restrictions)

The user has explicitly authorized **not to skimp on tables or fields for maintaining history**. This means:

### 2.1. Global Activity Log
- Implement `spatie/laravel-activitylog` or equivalent from day one.
- Every creation, modification, or deletion of business entities must be recorded with: user, IP, user agent, before/after values.

### 2.2. History tables for critical entities
For entities whose state evolves over time (accounts receivable, orders, inventory, contracts), create `*_history` or `*_movements` tables that record **every state change** with a timestamp and the responsible user.

Example: `accounts_receivable_movements` records every payment, adjustment, credit note applied — the balance is never updated in place without leaving a trail.

### 2.3. External integration logs
Every call to an external system (tax authority, payment gateways, third-party APIs) is persisted in an `integration_logs` table with: endpoint, payload sent, response, status code, duration, timestamp. This is **non-negotiable** for future debugging.

### 2.4. Critical user action logs
Login, logout, failed attempts, permission changes, access to sensitive information. Dedicated table `user_action_logs`.

### 2.5. Errors: full context
Every exception must be logged with: stack trace, current user, request data (sanitized), module, attempted action. Use separate Laravel Log channels for different severity levels.

---

## 3. Code Architecture

### 3.1. Layers and responsibilities
```
Controller    → receives request, validates (Form Request), calls Service/Action, returns Response/Resource.
Form Request  → validates input structure and rules.
Service/Action → business logic. One Action = one use case.
Model         → represents data and relationships. Mutators, accessors, simple scopes.
Repository    → only if the query is complex and reusable. Not mandatory.
Resource      → structures the JSON response.
DTO           → transports data between layers when associative arrays become fragile.
Event/Listener → decouple side-effects.
Job           → heavy, asynchronous, or retriable processes.
Policy        → authorization.
```

### 3.2. Hard rules
- **Lean models.** Models do not contain complex business rules. Only relationships, scopes, accessors/mutators, and basic queries.
- **One Action does one thing.** `RegisterPaymentAction`, `GenerateInvoiceAction`, `CancelOrderAction`. No `InvoiceService` classes with 20 methods.
- **No business logic in Blade or migrations.**
- **No raw queries in controllers.** If you need raw SQL, it goes in a documented Repository or Service.

### 3.3. Database transactions
Every operation that modifies more than one related table is wrapped in `DB::transaction()`. If something fails halfway, no inconsistent data remains.

### 3.4. Inter-module communication — two lanes

The choice depends on whether the result affects the current flow.

#### Lane 1: Synchronous Contracts (primary)
When the result matters to the caller — if it fails, the flow must abort.

- Import only `Contracts/` and `Data/` from other modules. **Never `Services/` or `Actions/`.**
- Exception: `Models/` allowed only for FK relationships (`belongsTo`/`hasMany`).
- Contracts return DTOs, never Models.
- Declare dependencies in the module's ServiceProvider: `protected array $dependsOn = ['Inventory']`. No circular dependencies.

```php
// Contract exposed by the Inventory module
interface InventoryContract
{
    public function reserve(OrderData $order): ReservationData;
    public function checkStock(int $productId): StockData;
}
```

#### Lane 2: Events (side-effects only)
When the reaction is independent of the main flow's outcome. The emitting module does not know or care who listens.

- Use **ONLY** when the listener's success or failure does NOT affect the emitter.
- Valid use cases: audit logs, notifications, analytics, cache warming.
- **Hard rule:** if a listener needs to cause a rollback or affect the emitter's result → use a Contract, not an Event.
- Events are dispatched **after** business logic has successfully completed.

```php
public function __invoke(OrderInputData $data): Order
{
    $order = Order::create($data->toArray());
    // ... business logic via Contracts ...

    // Side-effects only — after everything succeeds
    OrderCreated::dispatch($order);

    return $order;
}
```

#### Quick decision guide

| Scenario | Lane | Reason |
|---|---|---|
| Reserve inventory when creating an order | Contract | Failure must abort the order |
| Notify customer after order is created | Event | Notification failure must not abort |
| Calculate tax via external module | Contract | Amount is needed to continue |
| Record audit log entry | Event | Log failure does not affect flow |
| Sync to analytics/reporting | Event | Independent side-effect |

---

## 4. Modularity and Integration

### 4.1. Modular structure from the start
Each module lives in its own namespace and folder (`app/Modules/Collections`, `app/Modules/Inventory`, etc.) or use `nwidart/laravel-modules`. The choice is documented in an ADR.

### 4.2. Inter-module communication
See §3.4 for the full two-lane guide (Contracts vs Events).

- **Contract** when the result affects the current flow (failure must abort).
- **Event** when it is an independent side-effect (audit, notifications, analytics).
- **Prohibited:** importing `Services/` or `Actions/` from another module directly.
- **Prohibited:** importing `Models/` from another module except for documented FK relationships.
- Any exception requires justification in an ADR.

### 4.3. No circular dependencies
If module A depends on B and B depends on A, there is a design error. You probably need a shared module C or events.

### 4.4. Shared catalogs and data
Data used by multiple modules (customers, products, currencies, branches) lives in a `Core` or `Shared` module. Never duplicated.

---

## 5. Reuse and Discoverability

### 5.1. Mandatory INDEX.md
`docs/INDEX.md` maintains an updated catalog of:
- Global helpers and where they are.
- Reusable traits and what they do.
- Public Actions/Services per module.
- System events and who listens (Lane 2).
- Cross-module Contracts (Lane 1).
- Custom Artisan commands.

**Every time you create something reusable, update this file in the same PR/commit.**

### 5.2. Three-file convention per module
Every backend module (`app/Modules/{Name}/`) and every frontend feature (`src/features/{name}/`) must contain:

```
{Module}/
├── README.md      ← purpose, entities, public services, events, dependencies
├── ADR.md         ← decisions log scoped to this module
└── GLOSSARY.md    ← module terms used inside this module
```

- `README.md` — use the template at `backend/module_readme_template.md` or `docs/features/feature_template.md`.
- `ADR.md` — use the template at `backend/module_adr_template.md` or `frontend/feature_adr_template.md`. Scoped decisions only; cross-module decisions go in `backend/adr.md` or `frontend/adr.md`.
- `GLOSSARY.md` — use the template at `backend/module_glossary_template.md` or `frontend/feature_glossary_template.md`.

### 5.3. Spec-Driven Development
Every feature starts with a spec before any code is written. All specs live at the repo root under `spec/`.

**Artifact flow**:
1. `spec/{slug}/spec.md` — Why + What (requirements, user stories, acceptance criteria)
2. `spec/{slug}/plan.md` — How (data model, modules touched, API surface, files to modify)
3. `spec/{slug}/tasks.md` — ordered, testable execution checklist

No code is merged without a matching `spec/{slug}/` folder. Use templates in `spec/_templates/`. See `spec/README.md` for the full process.

### 5.4. Before creating, search
Before generating a helper, trait, scope, or utility method, **review INDEX.md and READMEs**. If something similar already exists, reuse it. If it needs extending, extend it.

---

## 6. Testing with Pest (mandatory)

### 6.1. Rules
- Every public Action or Service has **at least one test**.
- Every API endpoint has a **Feature test** covering: happy path, failed validation, denied authorization.
- Reported bugs are accompanied by a test that reproduces the bug **before** fixing it (regression).
- Minimum coverage target: **70%** global, **90%** in financial modules.

### 6.2. Structure
```
tests/
  Unit/         → pure logic, no DB or HTTP.
  Feature/      → endpoints, commands, complete flows.
  Integration/  → integrations with external services (mocked).
```

### 6.3. Cases to ALWAYS cover
- Happy path.
- Validations (missing fields, invalid formats).
- Authorization (user without permission).
- Edge cases: boundary values, border dates, zero or negative quantities, empty strings.
- Concurrency when applicable (two users editing the same record).

### 6.4. Factories and Seeders
- Every model has its factory.
- Seeders are separated into: `DatabaseSeeder` (base catalogs, indispensable for production) and `DemoSeeder` (demo data, development only).

### 6.5. Test documentation
Each test describes its intent with a readable `it('...')`:

```php
it('generates due date by adding credit_days to invoice_date')
```

Not `test_invoice_works`.

---

## 7. Performance and Scalability

### 7.1. N+1 is a bug, not an optimization
- Every relationship that will be iterated uses `with()` (eager loading).
- Configure `Model::preventLazyLoading()` in development and testing environments to detect N+1 automatically.

### 7.2. Mandatory pagination on listings
No endpoint that returns a collection can return all records without pagination. Default `per_page = 25`, maximum `100`.

### 7.3. Queues for heavy processes
- Large report generation → Job in queue.
- Sending emails → Job in queue.
- Mass calculations (month-end closes, recalculations) → Job in queue.
- Non-critical external API calls → Job in queue with retries.

### 7.4. Strategic caching, not compulsive
- Catalogs that change infrequently (currencies, countries, states) → cache.
- Results from heavy queries used in dashboards → cache with clear invalidation.
- **Document every cache invalidation.** "Stale data" bugs are the hardest to debug.

### 7.5. DB indexes
When you add a query with `WHERE`, `ORDER BY`, or `JOIN` on an unindexed column and the expected volume exceeds 10K rows, add the index in a migration alongside the feature.

---

## 8. Money, Dates, and Timezones

### 8.1. Money
- Store as `DECIMAL`. Never `FLOAT`.
- Operations with `bcmath` or libraries like `brick/money` for complex operations (multi-currency, conversions).
- Always store the **currency** alongside the amount (`amount`, `currency_code`).
- For multi-currency, also store the **exchange rate applied** and the **exchange rate date** in the record.

### 8.2. Dates
- In DB: **always UTC**.
- In presentation: convert to the user's or organization's timezone.
- Use `Carbon` consistently.
- Distinguish `DATE` (no time, e.g., invoice date) from `DATETIME` (with time, e.g., payment timestamp).

### 8.3. Timezone configuration
- `config/app.php` → `'timezone' => 'UTC'`.
- The user/company timezone is stored in their profile/configuration and applied in presentation.

---

## 9. Security

### 9.1. Authorization
- **Every endpoint** has a Policy or Gate. No exceptions.
- Do not trust that the frontend hides a button; the backend validates.

### 9.2. Input validation
- Form Requests for all user input.
- Strict rules: type, size, format, range.
- Sanitize HTML if it will be rendered (`{{ }}` in Blade already escapes, but watch `{!! !!}`).

### 9.3. Sensitive data
- Passwords: `bcrypt` (Laravel default).
- API tokens, third-party keys: `encrypted` cast on the model.
- PII (tax IDs, national IDs, banking data): consider encryption at rest per applicable regulation.

### 9.4. Rate limiting
- Public and authentication endpoints: rate limit mandatory.
- Internal APIs: rate limit per user.

### 9.5. SQL Injection and XSS
- **Never** concatenate user input in raw queries. Use bindings.
- In Blade, `{{ }}` always. `{!! !!}` only with HTML you generated.

---

## 10. Error Handling

### 10.1. Specific exceptions, not generic
- Create domain exceptions: `InsufficientBalanceException`, `InvoiceAlreadyPaidException`, `CreditLimitExceededException`.
- Each exception has a clear message and its appropriate HTTP code when serialized.

### 10.2. User messages
- End users NEVER see stack traces.
- Messages in the user's language, clear, actionable. Section 10.4 defines how.
- Technical details go to the log, not the user.

### 10.3. Rollback
- Every multi-table operation → `DB::transaction()`.
- If an exception occurs inside, rollback is automatic.

### 10.4. Localized messages and human field labels

Section 10.2 has always required messages in the user's language. It never said how, so it did not happen. This section is the mechanism.

The rule it implements: **identifiers stay English, the text rendered from them does not.** A user reading "The tax_id field must be 13 characters" is being shown a database column. They should read "El RFC debe tener 13 caracteres."

#### Locale configuration

```php
// config/app.php — never env() outside config/
'locale'          => 'es_MX',
'fallback_locale' => 'en',
```

```bash
php artisan lang:publish   # creates lang/es_MX/validation.php
```

`es_MX` is this template's default. Change it if the project's users read something else — the mechanism is the same either way.

#### Field labels: two tiers

**Global** — `lang/es_MX/validation.php`, for vocabulary that means the same thing everywhere:

```php
'attributes' => [
    'tax_id'  => 'RFC',
    'curp'    => 'CURP',
    'email'   => 'Correo electrónico',
    'user_id' => 'ID de usuario',
],
```

**Local** — `attributes()` on the FormRequest, for terms scoped to one module:

```php
public function attributes(): array
{
    return [
        'reference' => 'Folio de la orden',
    ];
}
```

**Which tier**: if two modules mean different things by the same field name, the label MUST be local. A global entry that is right for `Orders` and wrong for `Billing` is worse than no entry — it renders a confident, incorrect label in a place nobody thinks to check.

#### The payload keys are not translated

This is the invariant that protects section 12.2. Laravel's `422` looks like:

```jsonc
{
  "message": "El RFC no tiene un formato válido.",
  "errors": {
    "tax_id": ["El RFC no tiene un formato válido."]
    //  ↑ key: the English field name, forever
  }
}
```

The frontend attaches each message to its input **by that key**. Translating keys to `rfc` silently breaks every form's error mapping — the request fails, the API reports why, and the field stays blank. Only message text and rendered labels are localized.

#### Domain exceptions

The class name is an identifier and stays English. Its message is user-facing and does not.

```php
class InsufficientBalanceException extends DomainException
{
    public function __construct(public readonly string $accountId)
    {
        parent::__construct(__('errors.insufficient_balance'));
    }
}
```

Messages go through `__()` and live in `lang/es_MX/errors.php`. A hardcoded Spanish string inside the class works until the project needs a second locale, and then it is scattered across fifty files.

#### Standard HTTP responses

Define these once, in the exception handler — not per endpoint, where they drift into eleven different phrasings of the same thing:

| Status | Meaning to the user |
|---|---|
| `401` | The session expired; sign in again |
| `403` | You do not have permission for this action |
| `404` | We could not find that record |
| `500` | Something went wrong on our side; try again |

Section 12.2 rule 9 requires the frontend to tell these apart. It can only do that if the backend distinguishes them in the first place.

#### GLOSSARY.md is the source of truth

Every module already ships a `GLOSSARY.md`, and that is where domain terms are defined — so that is where the identifier-to-label mapping belongs. The glossary **declares** it; `lang/` and the FormRequest **implement** it.

Without this, the mapping lives only in a PHP array that nobody connects to the domain, and the next developer adds `rfc_number` with no idea `tax_id` already exists.

---

## 11. APIs

### 11.1. Versioned from day one
`/api/v1/...`. Even if there is only v1 today.

### 11.2. Resources for all responses
Never return a model directly with `return $invoice`. Use `InvoiceResource`. This gives you control over which fields are exposed.

### 11.3. Correct HTTP codes
- `200` successful operation with body.
- `201` successful creation.
- `204` successful operation without body.
- `400` malformed request.
- `401` unauthenticated.
- `403` unauthorized.
- `404` not found.
- `422` validation failed.
- `500` server error (logs must have the detail).

### 11.4. Consistent response structure
Define a standard envelope and use it always:
```json
{
  "data": { ... },
  "meta": { "pagination": ... },
  "errors": [ ... ]
}
```

### 11.5. Documentation
Use Scramble (auto-generated from code). Document every endpoint when it is created, not "later".

---

## 12. UI Contract for Lists and Forms

Section 11 defines what the API returns. This section defines what the UI owes the user once it has that response.

These rules exist because every backend rule in this document stops at the API boundary. Section 7.2 forces every listing endpoint to paginate — but nothing forced the screen consuming it to render page controls, so screens shipped showing the first 25 records with no way to reach record 26. Section 11.3 forces validation failures to return `422` with per-field errors — but nothing forced the form to display them, so forms shipped that reject a submission and say nothing.

Neither failure breaks a test. Both look finished in a demo. That is exactly why they need to be rules.

### 12.1. Lists and tables

Any screen rendering a collection from a paginated endpoint ships all five:

1. **Pagination controls, driven by the API's own metadata.** Render current page, page size, and total count from `meta.pagination` — never infer them from the length of the returned array. If the endpoint paginates and the screen has no control to change page, the feature is incomplete.

2. **A loading state that holds the layout.** A skeleton matching the table's shape, not a blank region and not a centered spinner that collapses the page height. Layout that jumps when data lands reads as a bug to the user.

3. **An empty state that distinguishes two different situations.** "No results match these filters" and "nothing has been created yet" require different copy and different actions — the first offers to clear filters, the second offers to create the first record. Collapsing both into one "No data" message strands the user in the first case, because the fix (clear the filter) is invisible.

4. **An error state with a retry affordance.** A failed fetch is not an empty list. Rendering an empty table for a 500 tells the user their data is gone.

5. **Page, sort, and filter state in the URL.** `?page=3&sort=-created_at&status=active`. This is what makes a filtered view shareable, survivable across a refresh, and correct when the user presses the browser back button. State held only in `useState` fails all three.

```tsx
const searchParams = useSearchParams()
const page = Number(searchParams.get('page') ?? 1)

const { data, isPending, isError, refetch } = useQuery({
  queryKey: ['orders', page, sort, filters],
  queryFn: () => orderService.list({ page, sort, ...filters }),
})

if (isPending) return <OrderTableSkeleton />
if (isError)   return <ErrorState onRetry={refetch} />
if (!data.data.length) return <EmptyState hasFilters={hasActiveFilters} />

return (
  <>
    <OrderTable rows={data.data} />
    <Pagination meta={data.meta.pagination} />
  </>
)
```

### 12.2. Forms

Any form that submits to the API ships all four:

6. **`422` responses map to the field that caused them.** Laravel returns `errors: { field: ["message"] }`. Walk that object and attach each message to its own input via `setError`. A single toast saying "Validation failed" makes the user hunt for which of eleven fields is wrong. Errors that belong to no field (cross-field rules, business invariants) get a form-level region — they must not be silently dropped because they had no input to attach to.

7. **The submit control is disabled and shows progress while the request is in flight.** This is what prevents the double submission that creates two orders.

8. **Success is confirmed visibly.** A form that clears itself with no message is indistinguishable from a form that failed silently.

9. **Failures that are not `422` are surfaced distinctly, never swallowed.** `401` means the session expired and the user must re-authenticate — not "validation failed". `403` means they lack permission and retrying will not help. `500` and network failures are retryable and must say so. A `catch` block that logs to the console and returns is a bug, not error handling.

```tsx
const mutation = useMutation({
  mutationFn: orderService.create,
  onSuccess: () => { toast.success('Order created'); form.reset() },
  onError: (error) => {
    if (isAxiosError(error) && error.response?.status === 422) {
      const { errors, message } = error.response.data
      Object.entries(errors ?? {}).forEach(([field, messages]) => {
        form.setError(field, { message: (messages as string[])[0] })
      })
      if (!errors) { form.setError('root', { message }) }
      return
    }
    form.setError('root', { message: toUserMessage(error) })
  },
})

<Button type="submit" disabled={mutation.isPending}>
  {mutation.isPending ? <Spinner /> : 'Create order'}
</Button>
```

### 12.3. The backend half of the contract

Rule 6 is only satisfiable if the backend leaves the `422` payload intact. Laravel's `ValidationException` already produces the required shape — do not catch it and re-throw a flattened `{"message": "Invalid data"}`. Flattening it moves the failure to the frontend, where it cannot be fixed.

---

## 13. Code Conventions

### 13.1. Language

Three categories, three different answers. Confusing them is what produces either `app/Modules/Pedidos/` or an error screen reading "The tax_id field is invalid."

| What | Language | Why |
|---|---|---|
| **Identifiers** — classes, methods, variables, DB tables and columns, route slugs, module and feature folders, spec slugs, exception class names | **English, always** | Anti-pattern 22. A codebase mixing languages in its identifiers cannot be searched, and forces every future contributor to guess which half a name lives in |
| **Generated file content** — `README.md`, `ADR.md`, `GLOSSARY.md`, specs, plans, templates | **English, always** | Anti-pattern 23 |
| **Text an end user reads** — validation messages, field labels, domain exception messages, HTTP error copy, success confirmations | **The app's configured locale** (`es_MX` by default here) | Section 10.4. The user did not choose your identifier vocabulary and should never see it |

The third row does **not** license translating identifiers. `tax_id` stays `tax_id` in the column, the model, and the `422` payload key; `RFC` is only what gets rendered. Section 10.4 defines the mechanism that keeps those two apart.

- **Commit messages:** Conventional Commits (see `CLAUDE.md`).

### 13.2. Style
- PSR-12.
- `php-cs-fixer` or `Laravel Pint` configured and running in pre-commit.
- PHPStan/Larastan minimum level 6, target 8.

### 13.3. Names
- Models singular: `Invoice`, not `Invoices`.
- Tables plural: `invoices`.
- Pivots alphabetical: `customer_invoice`.
- Actions imperative: `RegisterPaymentAction`, `GenerateInvoiceAction`.
- Boolean prefix `is_`, `has_`, `can_`: `is_active`, `has_credit`.

---

## 14. Prohibited Anti-Patterns

> The complete, canonical numbered list lives in `CLAUDE.md` and currently runs to 26. The list below stops at 20 — entries 21 through 26 (migrations without spec justification, non-English identifiers, non-English file content, the two UI-contract entries from section 12, and the localization entry from section 10.4) are defined there. `code-reviewer` checks the `CLAUDE.md` list.

If Claude Code is about to do any of these, **it must stop and warn**:

1. Business logic in Controller.
2. Business logic in Blade.
3. Raw SQL queries in Controller.
4. `FLOAT` or `DOUBLE` for money.
5. Recurring date/total calculations that could be persisted.
6. Models from one module imported directly into another module (without going through an interface or event).
7. Public methods over 30 lines.
8. Classes over 200 lines (check if it has multiple responsibilities).
9. Migrations with business logic.
10. Tests omitted "because it's trivial".
11. `dd()`, `dump()`, `var_dump()` in committed code.
12. Repeated magic strings (`'pending'`, `'paid'` in 10 places — use constants or enums).
13. Auto-increment IDs exposed in public URLs without necessity.
14. Physical deletion (`forceDelete`) of transactional records without documented justification.
15. Endpoints without Policy/Gate.
16. Endpoints without Form Request.
17. Listings without pagination.
18. `whereIn` with thousands of IDs (use joins or subqueries).
19. Relationships loaded in loops (N+1).
20. Sensitive data in logs (passwords, tokens, card numbers).

---

## 15. Checklist Before Closing a Task

Claude Code must verify before declaring a task complete:

- [ ] Does the code follow the defined architecture (thin Controller, Action, etc.)?
- [ ] Are there Pest tests covering happy path, validation, and authorization?
- [ ] Do migrations have all audit fields?
- [ ] Are derived data persisted, not calculated on the fly?
- [ ] Was `INDEX.md` updated if something reusable was created?
- [ ] Was the module's `README.md` updated if its public surface changed?
- [ ] Are multi-table operations inside `DB::transaction()`?
- [ ] Are there Policy/Gate on new endpoints?
- [ ] Are there Form Requests on new endpoints?
- [ ] Were non-obvious decisions documented (ADR or README)?
- [ ] Were `dd()`, `dump()`, commented code, and TODOs without a ticket removed?
- [ ] Does the code pass Pint and PHPStan at the agreed level?
- [ ] If financial data was touched, is it in `DECIMAL` with the correct precision?
- [ ] If the operation is heavy, is it in a queue?
- [ ] If an external API was called, was the integration log persisted?
- [ ] If a new module/feature was created: do `ADR.md` and `GLOSSARY.md` exist alongside `README.md`?
- [ ] If a non-obvious decision was made: is it logged in the module's `ADR.md` (not the central log)?
- [ ] If a list was built: pagination controls, loading skeleton, error state with retry, empty state distinguishing "no matches" from "nothing yet", and page/sort/filter in the URL? (§12.1)
- [ ] If a form was built: `422` mapped to the offending fields, submit disabled while pending, success visible, non-`422` failures surfaced? (§12.2)

---

## 16. When in Doubt

If after reading this document you are still unsure how to proceed:

1. **Ask the user.** An extra question is preferable to a refactor tomorrow.
2. **Propose 2–3 alternatives** with explicit trade-offs. Do not decide silently.
3. **Document the decision** in the module README or in an ADR.

> Final reminder: this system will live 5+ years. Every shortcut today is compounded debt tomorrow. **Do it right the first time.**
