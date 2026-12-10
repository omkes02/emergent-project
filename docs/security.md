# StayEase — Authentication & Security Architecture

> **Status:** Draft Blueprint (Pending Approval)  
> **Related Docs:** [SRS.md](./SRS.md) | [architecture.md](./architecture.md) | [api-specification.md](./api-specification.md)

---

## 1. Authentication & Token Storage Strategy

### 1.1 Dual-Token Architecture
| Token Type | Format | TTL | Storage (Client) | Storage (Server) | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Access Token** | Signed JWT (`HS256`) | **15 minutes** | React **in-memory** state (never `localStorage`) | Stateless verification | Authorizes API requests via `Authorization: Bearer <token>` |
| **Refresh Token** | 32-byte crypto random opaque string | **7 days** | **`HttpOnly` Cookie** (`Path=/api/v1/auth`) | **SHA-256 hash** in `refresh_tokens` table | Rotates session & issues new access tokens |

### 1.2 Token Storage Trade-Off Analysis

| Option | XSS Risk | CSRF Risk | Multi-Tab / Page Reload | Decision |
| :--- | :--- | :--- | :--- | :--- |
| Both tokens in `localStorage` | **High** (any XSS script steals long-lived refresh token) | None | Persists | **Rejected** |
| Access in memory + Refresh in `HttpOnly` cookie | **Low** (refresh token unreachable from JS; access token expires in 15m) | **Medium** (mitigated via `SameSite` + CORS + Origin check on `/auth/refresh`) | Page reload silently calls `POST /auth/refresh` | **Selected** |
| Both in `HttpOnly` cookies | Low | Requires explicit CSRF double-submit tokens on every mutating endpoint | Persists | Rejected for API simplicity with `Authorization` header |

> **Cross-Origin Deployment Note (Vercel/Localhost React ↔ Render API):**  
> Because the React frontend and Render backend may sit on different origins in production, refresh cookies in `NODE_ENV=production` must use `HttpOnly: true, Secure: true, SameSite: 'none', Path: '/api/v1/auth'`, paired with strict `Origin` header validation against `CORS_ALLOWED_ORIGINS` on `/auth/refresh` and `/auth/logout`.

### 1.3 Refresh Token Rotation & Theft Detection
1. On `POST /auth/login` or `/register`, server generates a `familyId` (UUID) and opaque token `T1`, stores `SHA256(T1)` in `refresh_tokens`, and sets cookie `T1`.
2. On `POST /auth/refresh`, server hashes incoming token `T1`:
   - If `T1` does not exist or `expiresAt <= NOW()` → `401`.
   - **If `T1.revokedAt !== null` (already used/rotated!)** → indicates stolen token replay! Server **revokes the entire `familyId`** (`UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL`) and returns `401 TOKEN_REUSE_DETECTED`.
   - Otherwise, inside a DB transaction: mark `T1.revokedAt = NOW()`, insert `T2` with same `familyId`, set `T1.replacedById = T2.id`, set cookie `T2`, and return new 15-minute JWT access token.

---

## 2. Password Security
- **Algorithm:** **Argon2id** (`argon2` package) using OWASP-recommended parameters (`memoryCost: 19456` KiB / 19 MiB, `timeCost: 2`, `parallelism: 1`).
- **Fallback:** `bcryptjs` (cost 12) only if native C++ build fails on a constrained host; Argon2id is primary.
- **Verification:** Always constant-time verification via `argon2.verify()`. Login returns identical `401 INVALID_CREDENTIALS` error message and response shape whether email exists or password mismatches (prevents user enumeration).
- **Password Change:** Requires `currentPassword` and revokes all active refresh tokens for that user.

---

## 3. Authorization: RBAC + Resource Ownership

Every protected route passes through two distinct authorization checks:
1. **Coarse-grained RBAC (`requireRole(...roles)`):** Ensures `req.user.role` matches permitted roles (`CUSTOMER`, `HOTEL_MANAGER`, `ADMIN`).
2. **Fine-grained Ownership / Tenant Scoping (Service Layer):**
   - **Customer:** Can only read/cancel `bookings` where `booking.userId === req.user.id`, initiate/verify `payments` for their own bookings, and review their own `COMPLETED` bookings.
   - **Hotel Manager:** Can only update `hotels`, `room_types`, `daily_room_inventory`, and view/update `bookings` where `hotel.managerId === req.user.id`.
   - **Admin:** Full platform visibility; self-deactivation blocked.

---

## 4. Threat Model & Mitigation Matrix

| Threat / Vulnerability | Attack Vector in StayEase | Mitigation Strategy |
| :--- | :--- | :--- |
| **Broken Authentication** | Brute-force login, weak passwords, permanent sessions | Strong password policy (Zod), strict rate limiting on `/auth/login` & `/auth/register`, Argon2id hashing, 15m access JWT + 7d rotating refresh tokens |
| **Broken Authorization / IDOR** | Customer A calls `GET /bookings/<B-uuid>` or Manager A edits Manager B's room prices | Every single-resource service query checks `resource.userId === actor.id` or `resource.hotel.managerId === actor.id` unless `actor.role === 'ADMIN'`; UUID v4 prevents sequential ID guessing |
| **Privilege Escalation** | Attacker passes `"role": "ADMIN"` in `POST /auth/register` or `PATCH /users/profile` | Public registration hardcodes `role: 'CUSTOMER'`; Zod schemas strictly strip/reject `role`, `isActive`, `status` on user-facing endpoints |
| **Mass Assignment** | Passing `req.body` directly into `prisma.hotel.update({ data: req.body })` | Controllers pass only Zod-validated, explicitly picked DTO fields (`{ name, description, ... }`) into services |
| **SQL Injection** | Malicious search strings (`city=' OR 1=1--`) or raw lock queries | Prisma parameterized queries everywhere; raw SQL locking uses `prisma.$queryRaw` tagged template literals (`Prisma.sql`), never string concatenation |
| **Price Tampering** | Client sends `totalAmount: 1.00` in `POST /bookings` or `POST /payments/initiate` | Backend ignores any client price/amount and computes authoritative totals strictly from `daily_room_inventory` / `room_types.base_price` and `booking.total_amount` |
| **Race Condition / Overselling** | Two simultaneous `POST /bookings` grab the last room | PostgreSQL `SELECT ... FOR UPDATE` ordered by `date ASC` + `CHECK (reserved_rooms <= total_rooms)` |
| **Duplicate Booking / Payment Replay** | User double-clicks "Pay" or network retry replays `POST /bookings` | Mandatory/supported `Idempotency-Key` with `request_hash` check + partial unique index preventing multiple `SUCCESS`/`REFUNDED` payments per booking |
| **CORS Misconfiguration** | `origin: '*'` paired with `credentials: true` | Explicit allowlist parsed from `CORS_ALLOWED_ORIGINS` env var; rejects unknown origins when `credentials: true` |
| **Sensitive Data Exposure** | Returning `passwordHash`, `tokenHash`, stack traces, or DB errors | Explicit Prisma `select` projections / response mappers; centralized error handler hides internal stack traces in `production`; Pino redacts `req.headers.authorization`, `req.headers.cookie`, `password` |
| **Denial of Service (Resource Exhaustion)** | `GET /hotels?limit=1000000` or 3650-night booking range | Strict Zod bounds: `limit <= 50`, `nights <= 30`, global + route-level `express-rate-limit`, JSON body limit `100kb` |

---

## 5. HTTP Security Headers, Logging & Secrets

- **Helmet:** Enabled globally with strict defaults (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, disabling `X-Powered-By`).
- **Environment Variables:** Validated at boot with Zod (`src/config/env.js`). Missing or weak secrets (`JWT_ACCESS_SECRET.length < 32`) crash startup immediately (fail-fast).
- **Zero Secrets in Repo:** `.env` is gitignored; only `.env.example` with placeholder values is committed.
- **Secure Logging:** Pino logs structured JSON with `requestId`, `method`, `path`, `statusCode`, `durationMs`, and `userId` (never passwords, tokens, or full cookies).
