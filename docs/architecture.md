# StayEase — System Architecture Specification

> **Status:** Draft Blueprint (Pending Approval)  
> **Architecture Style:** Modular Monolith (Layered Clean Architecture)  
> **Related Docs:** [SRS.md](./SRS.md) | [database-design.md](./database-design.md) | [booking-workflow.md](./booking-workflow.md) | [security.md](./security.md)

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart LR
    Client["React SPA / API Client"] -->|HTTPS + Bearer JWT + HttpOnly Cookie| Edge["Express App Entry"]

    subgraph API["StayEase Node.js Modular Monolith (Render)"]
        direction TB
        MW["Global Middleware<br/>(Helmet, CORS, Rate Limit, Pino Logger, Request ID)"]
        Routes["Express Routers (/api/v1/*)"]
        Val["Zod Validation Middleware"]
        Auth["JWT Auth & RBAC Middleware"]
        Ctrl["Controllers (HTTP Translation)"]
        Svc["Services (Business Logic, Ownership, Transactions)"]
        Repo["Repositories (Prisma + Raw SQL Locks)"]
        Jobs["In-Process Hold Expiry Sweeper (60s)"]
        Err["Centralized Error Middleware"]

        MW --> Routes --> Val --> Auth --> Ctrl --> Svc --> Repo
        Ctrl -. throws AppError .-> Err
        Svc -. throws AppError .-> Err
        Jobs --> Svc
    end

    Repo -->|TLS + Connection Pool| DB[("Neon PostgreSQL 16+")]
    API -->|OpenAPI Spec| Docs["Swagger UI (/api/docs)"]
```

---

## 2. Technology Stack & Trade-Off Evaluation

| Component | Confirmed Choice | Alternative(s) | Reason & Trade-Off |
| :--- | :--- | :--- | :--- |
| **Runtime** | **Node.js (LTS 20/22)** | Deno, Bun | Mature ecosystem, predictable Prisma & Postgres drivers, universal PaaS support on Render. |
| **Framework** | **Express.js (v5 or v4 + async wrapper)** | Fastify | Massive ecosystem, straightforward middleware pipeline, easiest to explain cleanly in deep dives. Trade-off: Fastify has faster built-in JSON serialization, unnecessary for MVP scale. |
| **Language** | **JavaScript (ES Modules, `"type": "module"`)** | TypeScript | Confirmed for rapid 1-day build with zero compilation/build-step friction while retaining clean modern ESM imports and JSDoc types where helpful. Trade-off: no compile-time type checking; mitigated by strict **Zod** runtime validation and Vitest tests. |
| **Database** | **PostgreSQL (Neon Managed)** | MongoDB | Relational integrity, `CHECK` constraints, and `SELECT ... FOR UPDATE` row locking are critical to prevent double-booking. |
| **ORM** | **Prisma ORM** | Knex, Sequelize, raw `pg` | Declarative schema, reliable migrations, clean transaction API (`$transaction`) plus `$queryRaw` escape hatch for `FOR UPDATE`. |
| **Validation** | **Zod** | Joi, express-validator | Composable schemas, clear field-level error paths, zero-dependency footprint. |
| **Password Hashing** | **Argon2id (`argon2`)** | `bcrypt` / `bcryptjs` | OWASP-preferred memory-hard hashing. Fallback to `bcryptjs` only if native bindings fail in deployment. |
| **Logging** | **Pino + `pino-http`** | Winston | High-throughput structured JSON logs with native request redaction. |
| **Testing** | **Vitest + Supertest** | Jest | Fast ESM-native execution without Babel/CommonJS headaches. |
| **API Docs** | **Swagger / OpenAPI 3.0** | Postman collection only | Machine-readable contract for React integration and interactive testing. |
| **Hosting** | **Render (Web Service) + Neon (Postgres)** | Railway, Fly.io, AWS | Free/low-cost managed setup with native GitHub auto-deploy and TLS database pooling. |

---

## 3. Modular Directory Structure & Layer Responsibilities

```text
src/
├── app.js                      # Express app assembly (middleware, routes, error handler)
├── server.js                   # HTTP server boot, DB check, sweeper startup, graceful shutdown
├── config/
│   ├── env.js                  # Zod-validated environment configuration (fail-fast)
│   ├── db.js                   # Singleton PrismaClient + graceful disconnect
│   ├── logger.js               # Pino logger with sensitive field redaction
│   └── swagger.js              # OpenAPI 3.0 spec & Swagger UI setup
├── middleware/
│   ├── requestId.js            # Attaches/echoes X-Request-Id
│   ├── authenticate.js         # Verifies Bearer JWT & populates req.user
│   ├── authorize.js            # RBAC role guard: requireRole('ADMIN', ...)
│   ├── validate.js             # Runs Zod schema on body/query/params
│   ├── rateLimiter.js          # Global & auth-specific rate limiters
│   └── errorHandler.js         # Maps AppError, ZodError, Prisma errors -> JSON error envelope
├── jobs/
│   └── holdExpirationJob.js    # 60s interval sweeper expiring stale PENDING_PAYMENT holds
├── utils/
│   ├── AppError.js             # Custom operational error class (statusCode, code, details)
│   ├── asyncHandler.js         # Wraps async controllers so rejected promises reach errorHandler
│   ├── pagination.js           # Safe page/limit parsing & pagination meta builder
│   ├── money.js                # Integer-cents arithmetic helpers to prevent float drift
│   └── response.js             # Standard successResponse() & paginatedResponse() helpers
└── modules/
    ├── auth/                   # auth.routes.js, auth.controller.js, auth.service.js, auth.repository.js, auth.validator.js
    ├── users/
    ├── hotels/
    ├── rooms/
    ├── availability/
    ├── bookings/
    ├── payments/
    ├── reviews/
    ├── manager/
    ├── admin/
    └── notifications/
```

### Strict Layer Boundaries (Dependency Rule)
1. **Routes (`*.routes.js`):** Declare HTTP paths, attach `authenticate`, `authorize`, `validate`, and map to controller handlers. Zero business logic.
2. **Validators (`*.validator.js`):** Zod schemas validating `params`, `query`, and `body` strictly (rejecting unknown fields where appropriate).
3. **Controllers (`*.controller.js`):** Extract validated DTOs + `req.user`, invoke service methods, and format HTTP status + JSON envelope. **Never touch Prisma directly.**
4. **Services (`*.service.js`):** Own business rules, RBAC ownership checks, transaction orchestration (`prisma.$transaction`), state transitions, and notifications.
5. **Repositories (`*.repository.js`):** Encapsulate Prisma queries and raw SQL locking statements (`$queryRaw`). Keep SQL details out of services where practical.
6. **Middleware / Utilities / Config:** Cross-cutting concerns shared uniformly across modules.

---

## 4. Complete Request Lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as Global Middleware
    participant R as Router + Zod + Auth
    participant Ctrl as Controller
    participant Svc as Service
    participant Repo as Repository / Prisma
    participant DB as PostgreSQL
    participant Err as Error Handler

    C->>MW: POST /api/v1/bookings (Bearer JWT, Idempotency-Key, JSON)
    MW->>MW: Helmet, CORS check, Rate limit, Attach requestId, Pino log start
    MW->>R: Match /api/v1/bookings
    R->>R: Validate body via Zod -> Authenticate JWT -> Check role CUSTOMER
    R->>Ctrl: Validated req.body + req.user
    Ctrl->>Svc: createBooking(userId, dto, idempotencyKey)
    Svc->>Repo: Run inside prisma.$transaction(...)
    Repo->>DB: Upsert daily_room_inventory + SELECT ... FOR UPDATE
    DB-->>Repo: Locked rows
    alt Insufficient Inventory or Invalid State
        Svc-->>Err: throw AppError(409, 'INSUFFICIENT_INVENTORY')
        Err-->>C: 409 JSON Error Envelope + Pino log
    else Available
        Repo->>DB: UPDATE reserved_rooms + INSERT booking & items + COMMIT
        DB-->>Repo: Created booking
        Repo-->>Svc: Booking DTO
        Svc-->>Ctrl: Booking DTO
        Ctrl-->>C: 201 Created JSON Success Envelope + Pino log
    end
```

---

## 5. Failure Handling & Resilience Strategy

| Failure Scenario | Handling Mechanism |
| :--- | :--- |
| **Invalid request body / query / params** | Zod middleware catches and formats all field errors into `400 VALIDATION_ERROR` before reaching controllers. |
| **PostgreSQL serialization / unique constraint violation** | Prisma error codes (`P2002` unique violation, `P2025` record missing, `P2034` write conflict) are mapped cleanly in `errorHandler.js` to `409` or `404` instead of raw `500`. |
| **Database temporarily unreachable** | `GET /api/v1/health` returns `503 Service Unavailable`; Render restarts unhealthy instances automatically. |
| **Unhandled promise rejection / uncaught exception** | Process logs fatal error via Pino and performs graceful shutdown (`server.close()`, `prisma.$disconnect()`, clear sweeper interval). |
| **Sweeper crash or overlap** | Hold expiration job uses an `isRunning` mutex flag + `try/catch` so one failed tick logs an alert and never crashes the HTTP server or overlaps ticks. |

---

## 6. Engineering Decision Log (Initial Architecture Phase)

| ID | Problem | Proposed Solution | Alternatives Considered | Final Decision | Reason & Trade-Offs |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EDL-01** | Service architecture for 1-day production build | Modular monolith separated by domain modules & layers | Microservices (Auth, Booking, Payment services) | **Modular Monolith** | Zero inter-service network overhead, single ACID DB transaction across booking + inventory + payment, fast deployment. Trade-off: scales as one unit initially (acceptable for MVP). |
| **EDL-02** | Language choice for rapid 1-day build & deep-dive clarity | JavaScript (ESM) + Zod runtime schemas | TypeScript (`tsc` build) | **JavaScript (ESM)** | Confirmed by user; eliminates build/tsconfig friction while Zod enforces runtime contracts. Trade-off: requires discipline on JSDoc/DTO shape and thorough unit/integration tests. |
| **EDL-03** | Prevent double-booking under concurrent requests | `daily_room_inventory` + `SELECT ... FOR UPDATE` in `ORDER BY date ASC` + `CHECK` constraint | Range-overlap `COUNT(*)` query without row locks; `SERIALIZABLE` isolation | **Daily Inventory + Pessimistic Row Locking** | Eliminates phantom reads on overlapping dates with short deterministic row locks and zero retry storms. Trade-off: requires lazy row initialization for unseeded dates. |
| **EDL-04** | Refresh token storage for React SPA + Render API | Access token in memory + Refresh token in `HttpOnly` cookie (SHA-256 hashed in DB) | Both tokens in `localStorage`; stateless refresh JWTs | **In-memory Access + `HttpOnly` Rotating Refresh Cookie** | Protects long-lived refresh token from XSS and supports instant revocation/theft detection. Trade-off: requires `SameSite=None; Secure` + Origin validation across domains. |
| **EDL-05** | Temporary unpaid holds without locking inventory forever | 15-minute `expires_at` on `PENDING_PAYMENT` + 60s sweeper (`SKIP LOCKED`) | No hold until payment (causes payment-after-sold-out UX bug) | **15-Minute Hold + Background Sweeper** | Prevents customer from paying for a room that sold out during checkout. Trade-off: up to ~60s delay releasing expired holds (acceptable, and payment verify checks `expires_at > NOW()` strictly). |
| **EDL-06** | Floating-point drift in nightly rate sums | Integer minor-unit (cents) calculation utility persisted to `DECIMAL(10,2)` | Native JS `Number` addition | **Integer Cents Math + SQL `DECIMAL`** | Guarantees `0.1 + 0.2` float errors never affect payment totals. |
