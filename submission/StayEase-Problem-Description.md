# StayEase — Hotel Booking & Management System (Problem Description)

- **Live Deployed Demo:** https://stayease-api-3k9h.onrender.com
- **API Documentation (Swagger):** https://stayease-api-3k9h.onrender.com/api/docs
- **Health Check:** https://stayease-api-3k9h.onrender.com/api/v1/health
- **GitHub Repository:** https://github.com/omkes02/emergent-project

---

## 1. Problem Statement
Online hotel reservation platforms must solve two hard engineering problems simultaneously:
1. **Preventing Double-Booking & Overselling Under Concurrency:** When multiple customers attempt to reserve the last remaining room for overlapping dates at the same millisecond, naive `COUNT(*)` availability checks suffer from race conditions, partial overlaps, and orphaned unpaid holds.
2. **Strict Role & Ownership Isolation:** Hospitality platforms serve three distinct actors—**Customers**, **Hotel Managers**, and **Administrators**—requiring fine-grained resource ownership checks (preventing IDOR, price tampering, mass assignment, and privilege escalation).

---

## 2. Solution & System Architecture
**StayEase** is a production-oriented **modular monolithic** full-stack application built with **Node.js (ESM)**, **Express.js**, **PostgreSQL (Neon)**, **Prisma ORM**, **Zod**, **JWT + Argon2id**, **Pino**, **Vitest + Supertest**, **Swagger/OpenAPI**, and an integrated **SPA frontend** (`public/`) deployed on **Render**.

### Layered Request Flow
`Client` → `Request ID & Pino Logger` → `Helmet, CORS & Rate Limiter` → `Express Router` → `Zod Strict Validator` → `JWT Auth & RBAC Guard` → `Controller` → `Service (Business Rules & Ownership)` → `Repository (Prisma + Row Locks)` → `Neon PostgreSQL` → `Centralized Error Handler`

---

## 3. Core Engineering Highlights

### A. Zero-Overselling Daily Inventory & Concurrency Engine
- **Room Types vs. Physical Rooms:** Inventory is pooled per `(room_type_id, date)` in `daily_room_inventory` rather than locking specific room numbers, avoiding artificial fragmentation across multi-night stays.
- **Half-Open Date Intervals `[checkIn, checkOut)`:** Uses `ExistingCheckIn < RequestedCheckOut AND ExistingCheckOut > RequestedCheckIn` so back-to-back check-outs and check-ins on the same day never conflict.
- **Deadlock-Free Pessimistic Locking:** Inside a PostgreSQL transaction, missing night rows are lazily upserted (`ON CONFLICT DO NOTHING`) and locked in deterministic ascending order (`ORDER BY date ASC FOR UPDATE`). Storage-level `CHECK (reserved_rooms >= 0 AND reserved_rooms <= total_rooms)` acts as a hard database safety net.
- **15-Minute Holds & Background Sweeper:** Unpaid `PENDING_PAYMENT` bookings hold inventory for 15 minutes; a 60-second sweeper (`FOR UPDATE SKIP LOCKED`) expires stale holds and restores `reserved_rooms`, while payment verification strictly re-checks `expires_at > NOW()` under row lock.
- **Idempotency Protection:** `Idempotency-Key` + `request_hash` prevents duplicate bookings on retries (`409` on parameter mismatch), and a partial unique index enforces at most one `SUCCESS`/`REFUNDED` payment per booking.

### B. Security & Authentication Architecture
- **Dual-Token Strategy:** 15-minute JWT access tokens kept in memory (`Authorization: Bearer`) + 7-day opaque 256-bit refresh tokens stored SHA-256 hashed in PostgreSQL and delivered via `HttpOnly` cookies.
- **Token Theft Detection:** Refresh tokens rotate on every use; replaying a previously revoked token immediately revokes the entire `family_id`.
- **Hardening:** Argon2id password hashing, `.strict()` Zod schemas + explicit DTO whitelisting, server-authoritative pricing in integer cents, and service-layer ownership checks (`booking.userId === req.user.id`, `hotel.managerId === req.user.id`).

---

## 4. Key Features by Role
- **Customer:** Search active hotels by city, dates, guests, rooms, price, rating, and amenities; inspect real-time room availability; place 15-minute booking holds; complete simulated payments (`SUCCESS` / `FAILED` retry); cancel eligible bookings for simulated refunds; submit verified reviews after `COMPLETED` stays; view notifications.
- **Hotel Manager:** Create properties (`PENDING_APPROVAL`), manage room types and daily price/stop-sell overrides, view scoped hotel bookings, mark stays `COMPLETED`, and monitor occupancy % and confirmed revenue analytics.
- **Administrator:** Approve/suspend hotels, manage user roles/active flags, inspect all platform bookings and payments, and view platform-wide KPIs.

---

## 5. Verification & Observed Results
- **Automated Unit & HTTP Route Tests (`npm run test:unit`):** **7 test files, 28/28 tests passed** (`app.routes.test.js`, `auth.service.test.js`, `bookings.service.test.js`, `payments.service.test.js`, `security.middleware.test.js`, `availability.test.js`, `utils.test.js`).
- **Live Production Verification (`https://stayease-api-3k9h.onrender.com`):** Verified live `/`, `/api/docs.json`, `/api/v1/health` (`database: connected`), seeded Goa hotel search, booking creation + idempotent replay, simulated payment confirmation, cancellation + refund + inventory restoration, and Manager/Admin analytics against Neon PostgreSQL.
- **Known Limitations:** Simulated payment gateway (no real Stripe/Razorpay webhooks), single primary manager per hotel (`1:N`), URL-based image references, and in-memory rate limiting (Redis deferred until horizontal scaling).
