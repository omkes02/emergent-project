# StayEase — Technical Deep-Dive & Interview Preparation Guide

> Companion guide for defending every architectural, database, concurrency, security, and deployment decision in **StayEase**.

---

## 1. End-to-End Request Lifecycle Walkthrough

Consider `POST /api/v1/bookings` with `Authorization: Bearer <JWT>` and `Idempotency-Key: k1`:
1. **`requestIdMiddleware` ([requestId.js](file:///c:/Users/ayush/Downloads/emergent_project/src/middleware/requestId.js)):** Echoes or generates `X-Request-Id` and stores it on `req.requestId` & `res.locals.requestId`.
2. **`pinoHttp` ([app.js](file:///c:/Users/ayush/Downloads/emergent_project/src/app.js)):** Starts structured JSON request logging, redacting `authorization`, `cookie`, and password fields.
3. **`helmet` + `cors` + `globalRateLimiter`:** Sets secure HTTP headers, checks `Origin` against `CORS_ALLOWED_ORIGINS`, enforces rate limit, parses JSON (`100kb` max).
4. **`authenticate` ([authenticate.js](file:///c:/Users/ayush/Downloads/emergent_project/src/middleware/authenticate.js)):** Verifies `HS256` JWT signature & expiry, then queries `users` by primary key to ensure `isActive === true`.
5. **`requireRole('CUSTOMER')` ([authorize.js](file:///c:/Users/ayush/Downloads/emergent_project/src/middleware/authorize.js)):** Blocks managers/admins from placing customer reservations (`403 FORBIDDEN`).
6. **`validate(createBookingSchema)` ([validate.js](file:///c:/Users/ayush/Downloads/emergent_project/src/middleware/validate.js)):** Validates UUIDs, `YYYY-MM-DD` date strings, positive integer `quantity`/`guestsCount`, and rejects unknown fields (`.strict()`).
7. **`bookingsController.createBooking` → `bookingsService.createBooking` → `bookingsRepository.createBookingWithHold`:**
   - Validates `[checkIn, checkOut)` calendar dates and `nights <= 30`.
   - Inside `prisma.$transaction`: checks `(userId, idempotencyKey)` + `requestHash`, verifies active hotel/room and guest capacity, lazy-upserts `daily_room_inventory` rows, acquires **`SELECT ... FOR UPDATE` ordered by `date ASC`**, checks `!is_closed && total_rooms - reserved_rooms >= quantity`, computes nightly total in integer cents, increments `reserved_rooms`, inserts `Booking` (`PENDING_PAYMENT`, 15m TTL) + `BookingItem` + `Notification`, and commits.
8. **`errorHandler` ([errorHandler.js](file:///c:/Users/ayush/Downloads/emergent_project/src/middleware/errorHandler.js)):** Catches any rejected promise via `asyncHandler`, maps `AppError`/`ZodError`/`Prisma` errors to uniform `{ success: false, error: { code, message }, meta: { requestId } }`.

---

## 2. Security Checklist (Implemented vs Requires Live Verification)

- `[x]` Passwords hashed with **Argon2id** (`argon2.argon2id`, 19 MiB memory cost).
- `[x]` Short-lived **15m JWT access tokens** (`HS256`, secret ≥ 32 chars validated at startup).
- `[x]` **Opaque 256-bit refresh tokens** stored SHA-256 hashed in `refresh_tokens`, delivered via `HttpOnly` cookie, rotated on every use with **token-family revocation** on replay theft.
- `[x]` **RBAC + Ownership checks** on bookings, payments, hotels, room types, daily inventory, reviews, and notifications (IDOR prevention).
- `[x]` **Strict Zod `.strict()` schemas** + explicit DTO field whitelisting (mass assignment & role escalation prevention).
- `[x]` **Server-authoritative pricing** (client never supplies booking or payment amounts).
- `[x]` **Parameterized queries & tagged `Prisma.sql`** (SQL injection defense).
- `[x]` **Pino secret redaction**, `helmet()`, strict CORS allowlist, `100kb` JSON limit, `express-rate-limit`.
- `[ ]` **Pending live verification:** Run integration & security tests against PostgreSQL once `npm install` + `.env` are configured.

---

## 3. Known Limitations (Honest Assessment)

1. **Single-process Hold Sweeper:** `setInterval` in `holdExpirationJob.js` pauses if a Render free-tier instance sleeps on idle. Mitigated by enforcing `expiresAt > NOW()` inside `POST /payments/initiate` and `POST /payments/:id/verify` even before the sweeper runs.
2. **In-Memory Rate Limiting:** `express-rate-limit` stores counters in process memory; scaling horizontally to multiple Node instances would require a shared Redis store.
3. **Single Primary Manager per Hotel:** `hotels.managerId` is `1:N`; multiple co-managers for one property would require a `hotel_managers` M:N join table in Phase 2.
4. **Simulated Payments Only:** No cryptographic webhook signature verification from Stripe/Razorpay yet.
5. **URL-Based Image References:** Images are stored as validated URLs in `JSONB`; binary file uploads (S3/Cloudinary) are deferred.

---

## 4. Likely Deep-Dive Interview Questions & Strong Answers

1. **How do you prevent double booking when two users click "Book" on the last room at the exact same millisecond?**
   - Both requests enter a PostgreSQL transaction, ensure the `[checkIn, checkOut)` rows exist in `daily_room_inventory`, and execute `SELECT ... FROM daily_room_inventory ... ORDER BY date ASC FOR UPDATE`. PostgreSQL serializes access to those exact night rows—Transaction B blocks until Transaction A commits, then reads the updated `reserved_rooms`, sees `available = 0`, rolls back, and returns `409 INSUFFICIENT_INVENTORY`. Even if an application bug bypassed this check, `CHECK (reserved_rooms <= total_rooms)` fails at the storage layer.
2. **Why `ORDER BY date ASC` on `SELECT ... FOR UPDATE`?**
   - Deadlock prevention! If Tx1 books `[Dec 10, Dec 13)` locking Dec 12 then Dec 10, while Tx2 books `[Dec 11, Dec 14)` locking Dec 11 then Dec 12, they could deadlock. Ordering locks deterministically by `date ASC` guarantees a global lock acquisition order with zero lock cycles.
3. **Why did you store `nightly_breakdown` in `booking_items` instead of joining `room_types.base_price` later?**
   - Price snapshotting: hotel managers update `base_price` and `price_override` frequently. Historical and confirmed bookings must preserve the exact contracted nightly breakdown at booking time.
4. **How does your idempotency mechanism avoid charging or double-holding on network retries?**
   - `bookings` enforces a partial unique index on `(user_id, idempotency_key)` and stores `request_hash`. Retrying with the same key and payload returns the original booking (`200 OK`); reusing the key with different dates/room counts returns `409 IDEMPOTENCY_KEY_REUSE_MISMATCH`. Similarly, `payments` enforces a unique `idempotency_key` and a partial unique index ensuring at most one `SUCCESS`/`REFUNDED` payment per `booking_id`.
5. **What happens if `payments/:id/verify` receives `outcome: "FAILED"`?**
   - Inside the transaction, `payment.status` is updated to `FAILED` (without throwing inside `$transaction` so it doesn't roll back!), while `booking.status` stays `PENDING_PAYMENT` until `expiresAt` so the user can retry with another payment method. After commit, the service throws `AppError(402, 'PAYMENT_FAILED')`.
