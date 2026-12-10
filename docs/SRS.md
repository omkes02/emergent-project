# StayEase — Software Requirements Specification (SRS)

> **Version:** 1.0 (Blueprint — Pending Approval)  
> **Project Name:** StayEase — Hotel Booking & Management System  
> **Target Stack:** Node.js (ESM), Express.js, PostgreSQL (Neon), Prisma ORM, Zod, JWT, Argon2id, Pino, Vitest + Supertest, Swagger/OpenAPI, Render  
> **Companion Blueprints:** [architecture.md](./architecture.md) | [database-design.md](./database-design.md) | [booking-workflow.md](./booking-workflow.md) | [api-specification.md](./api-specification.md) | [security.md](./security.md)

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) defines the complete functional, architectural, data, security, testing, and deployment requirements for **StayEase**, a production-oriented Hotel Booking and Management System backend API. It serves as the single source of truth for implementation, API integration (e.g., future React frontend), quality assurance, and technical review.

### 1.2 Document Conventions
- **MUST / SHALL:** Mandatory MVP requirement.
- **SHOULD:** Strongly recommended production practice included where feasible within the 1-day build.
- **MAY / PHASE 2:** Deferred or optional enhancement if time is constrained.

---

## 2. Project Overview

**StayEase** is a multi-role hotel booking and property management backend platform. Customers discover active hotels by destination, dates, guest count, room quantity, price, rating, and amenities; inspect real-time room availability; place temporary reservation holds; complete simulated payments; manage bookings/cancellations; and submit verified post-stay reviews. Hotel Managers manage their assigned properties, room types, daily inventory/pricing, and guest reservations. Administrators govern user roles, property approvals, platform-wide reservations, payment records, and analytics.

---

## 3. Project Objectives

1. Provide a clean, RESTful `/api/v1` backend ready for seamless React SPA consumption and documented via OpenAPI/Swagger.
2. Guarantee **zero double-booking and zero inventory overselling** under concurrent reservation load using PostgreSQL ACID transactions and pessimistic row-level locking.
3. Enforce strict authentication (JWT + rotating refresh tokens) and authorization (RBAC + resource ownership checks).
4. Maintain clean modular separation (`routes → validators → controllers → services → repositories → PostgreSQL`) with centralized error handling and structured logging.
5. Verify correctness through automated unit, integration, and concurrency tests, and deploy live to Render + Neon PostgreSQL.

---

## 4. Scope

### 4.1 In Scope (MVP — Priority Order)
1. Authentication & Authorization (`register`, `login`, `refresh`, `logout`, `me`, RBAC, ownership).
2. User Profile & Password Management.
3. Hotel CRUD & Amenity Tagging (Manager creation + Admin approval).
4. Room Type Management & Daily Inventory Overrides.
5. Hotel Search, Filtering, Sorting & Pagination with Date-Aware Availability.
6. Room Availability Engine & Nightly Pricing Calculation.
7. Booking Creation (15-min Hold), Idempotency, Cancellation & Inventory Restoration.
8. Simulated Payment Processing (Initiate, Verify, Fail, Refund Simulation).
9. Manager & Admin Dashboards (Bookings, Users, Hotel Moderation, Analytics).
10. **Secondary (if time permits in 1-day schedule):** Verified Reviews & Ratings, In-App Notifications.

### 4.2 Out of Scope (Deferred Beyond Initial Release)
- Live third-party payment gateways (Stripe/Razorpay webhooks).
- Microservices decomposition or external message brokers (Kafka/RabbitMQ).
- AI hotel recommendations, loyalty points, multi-currency FX conversion, multi-language i18n, and OTA channel-manager integrations (Booking.com/Expedia).
- Distributed Redis caching (omitted intentionally until horizontal scaling demands it).

---

## 5. Stakeholders

| Stakeholder | Description | Primary Goals |
| :--- | :--- | :--- |
| **Customer** | End traveler booking rooms | Fast accurate search, transparent pricing, reliable checkout, easy cancellation |
| **Hotel Manager** | Property operator | Accurate room inventory/pricing control, zero overbookings, clear occupancy/revenue metrics |
| **Administrator** | Platform operator | Quality control (hotel approvals), dispute/user management, platform financial visibility |
| **Frontend / QA Engineer** | Consumes `/api/v1` | Predictable JSON envelopes, clear validation errors, Swagger docs |

---

## 6. User Roles and Permissions

### 6.1 Role Definitions
- **`CUSTOMER`:** Self-registers publicly; searches hotels, books rooms, pays, cancels own bookings, submits reviews for own completed stays.
- **`HOTEL_MANAGER`:** Assigned by Admin (or promoted from user); creates/updates own hotels, room types, daily inventory/pricing, and views/completes bookings strictly for **assigned hotels (`hotel.managerId === user.id`)**.
- **`ADMIN`:** Full platform oversight; manages users/roles, approves/suspends hotels, views all bookings/payments, views platform analytics.

### 6.2 Role-Permission Matrix

| Capability / Resource | Public | Customer | Hotel Manager | Admin |
| :--- | :---: | :---: | :---: | :---: |
| Register (`CUSTOMER`) / Login / Refresh | Yes | Yes | Yes | Yes |
| Manage own profile & password | No | Yes | Yes | Yes |
| Search active hotels & check availability | Yes | Yes | Yes | Yes |
| Create hotel (`PENDING_APPROVAL`) | No | No | Yes (self-assigned) | Yes (any manager, can set `ACTIVE`) |
| Update hotel / room types / daily inventory | No | No | **Assigned hotels only** | Yes |
| Approve / suspend / deactivate hotel | No | No | No | Yes |
| Create booking / initiate & verify payment | No | Yes | No | No |
| View booking details | No | **Own bookings** | **Own hotel bookings** | Yes (all) |
| Cancel booking | No | **Own (within policy)** | **Own hotel (force cancel)** | Yes (all) |
| Mark `CONFIRMED` booking as `COMPLETED` | No | No | **Own hotel (on/after check-in)** | Yes |
| Submit review | No | **Own `COMPLETED` stay** | No | No |
| Delete / hide review | No | **Own review** | No | Yes |
| View Manager analytics | No | No | **Own hotels** | No (uses Admin analytics) |
| View all users / update roles / Admin analytics | No | No | No | Yes |
| View & mark own notifications read | No | Yes | Yes | Yes |

---

## 7. Functional Requirements Summary

- **FR-01 Auth:** System shall hash passwords with Argon2id, issue 15m JWT access tokens and 7d rotating `HttpOnly` refresh cookies, and revoke token families on replay detection.
- **FR-02 Profile:** Authenticated users shall view/update `fullName` & `phone` and change passwords (invalidating active sessions).
- **FR-03 Hotels:** Managers/Admins shall create and update hotels with amenities; only `ACTIVE` hotels appear in public search.
- **FR-04 Search:** Customers/Public shall filter active hotels by `city`, `[checkIn, checkOut)`, `guests`, `rooms`, price range, rating, star rating, and amenities with sorting and pagination.
- **FR-05 Room Types:** Managers shall add, edit, and activate/deactivate room types; reducing `totalRooms` below already-reserved future inventory shall be rejected.
- **FR-06 Availability Engine:** System shall compute availability across every night in `[checkIn, checkOut)` using half-open intervals and prevent overselling via PostgreSQL `SELECT ... FOR UPDATE`.
- **FR-07 Bookings:** Customers shall create `PENDING_PAYMENT` bookings with 15-minute inventory holds and `Idempotency-Key` deduplication.
- **FR-08 Payments:** System shall support simulated payment initiation, verification (`SUCCESS`/`FAILED`), duplicate payment prevention, and refund recording.
- **FR-09 Cancellations:** Eligible bookings shall transition to `CANCELLED`, restore `daily_room_inventory.reserved_rooms`, and mark paid transactions `REFUNDED`.
- **FR-10 Reviews:** Customers with `COMPLETED` bookings shall post one verified review per booking, updating hotel `avgRating` and `reviewCount` atomically.
- **FR-11 Manager Dashboard:** Managers shall view assigned properties, reservations, occupancy %, and confirmed revenue.
- **FR-12 Admin Dashboard:** Admins shall manage users, approve/suspend hotels, inspect bookings/payments, and view platform KPIs.
- **FR-13 Notifications:** System shall record in-app notifications for key booking, payment, refund, and approval events.
- **FR-14 Reporting & Analytics:** Manager and Admin endpoints shall compute real-time SQL aggregations over confirmed bookings and daily inventory.

---

## 8. Detailed Module Specifications

### Module 1: Authentication and Authorization
- **Description:** Handles registration, credential verification, JWT issuance, refresh token rotation, logout, and RBAC enforcement.
- **Business Objective:** Protect user accounts and enforce role/ownership boundaries.
- **Actors:** Public, Customer, Hotel Manager, Admin.
- **Input:** `email`, `password`, `fullName`, `phone`, refresh cookie / Bearer JWT.
- **Output:** Safe user object, 15m `accessToken`, `HttpOnly` `refreshToken` cookie.
- **Business & Validation Rules:** Public signup forces `role = CUSTOMER`; email normalized lowercase; password ≥ 8 chars (upper, lower, number/symbol); rate limit 10 req/15m on login/register.
- **Error Scenarios:** `409 EMAIL_ALREADY_EXISTS`, `401 INVALID_CREDENTIALS`, `403 ACCOUNT_SUSPENDED`, `401 TOKEN_REUSE_DETECTED`.
- **Dependencies:** `users`, `refresh_tokens`.
- **Acceptance Criteria:** Registered user logs in, refreshes token once (old token invalidated), reusing old token revokes entire session family.

### Module 2: User Profile Management
- **Description:** Allows authenticated users to inspect and update personal profile details and change password.
- **Business Objective:** Self-service account maintenance without admin intervention.
- **Actors:** Customer, Hotel Manager, Admin.
- **Input:** `{ fullName, phone }` or `{ currentPassword, newPassword }`.
- **Output:** Updated user profile (excluding `passwordHash`).
- **Business & Validation Rules:** Cannot mutate `role`, `email`, or `isActive` via profile endpoints; password change revokes all active refresh tokens.
- **Error Scenarios:** `400 VALIDATION_ERROR`, `401 INVALID_CURRENT_PASSWORD`.
- **Dependencies:** Module 1 (`users`, `refresh_tokens`).
- **Acceptance Criteria:** Updating profile persists changes; changing password invalidates prior refresh tokens.

### Module 3: Hotel Management
- **Description:** Property onboarding, metadata editing, amenity association, and Admin approval lifecycle.
- **Business Objective:** Maintain curated, accurate hotel listings.
- **Actors:** Hotel Manager, Admin.
- **Input:** Hotel address, city, star rating, description, check-in/out times, images, `amenityIds`.
- **Output:** Hotel entity with linked amenities and `status`.
- **Business & Validation Rules:** Manager-created hotels start as `PENDING_APPROVAL`; only Admin sets `ACTIVE` or `SUSPENDED`. Slug auto-generated uniquely.
- **Error Scenarios:** `403 NOT_HOTEL_OWNER`, `404 HOTEL_NOT_FOUND`, `404 AMENITY_NOT_FOUND`.
- **Dependencies:** Modules 1, 12 (`hotels`, `amenities`, `hotel_amenities`).
- **Acceptance Criteria:** Manager creates hotel (`PENDING_APPROVAL`), cannot search it publicly until Admin approves it to `ACTIVE`.

### Module 4: Hotel Search and Discovery
- **Description:** Public search endpoint supporting destination, dates, guests, rooms, price, rating, amenities, sorting, and pagination.
- **Business Objective:** Help customers quickly find available hotels matching their trip constraints.
- **Actors:** Public, Customer.
- **Input:** `city`, `checkIn`, `checkOut`, `guests`, `rooms`, `minPrice`, `maxPrice`, `minRating`, `starRating`, `amenities`, `sortBy`, `page`, `limit`.
- **Output:** Paginated list of `ACTIVE` hotels with `startingNightlyPrice` and summary metadata.
- **Business & Validation Rules:** Only `ACTIVE` hotels with ≥ 1 active `RoomType` satisfying guest capacity (`maxGuests * rooms >= guests`) and every-night availability across `[checkIn, checkOut)` are returned. `limit` capped at `50`.
- **Error Scenarios:** `400 INVALID_DATE_RANGE` (`checkOut <= checkIn`, `checkIn < today`, span `> 30` days).
- **Dependencies:** Modules 3, 5, 6.
- **Acceptance Criteria:** Fully booked hotel or inactive hotel is excluded when searching overlapping dates; available hotel appears with accurate starting nightly price.

### Module 5: Room Type Management
- **Description:** CRUD and activation toggle for room categories under a hotel.
- **Business Objective:** Allow managers to model room capacity, pricing, and features.
- **Actors:** Assigned Hotel Manager, Admin.
- **Input:** `name`, `description`, `maxGuests`, `totalRooms`, `basePrice`, `bedType`, `sizeSqm`, `amenities`, `images`.
- **Output:** Created/updated `RoomType` record.
- **Business & Validation Rules:** Unique `(hotelId, name)` case-insensitively; reducing `totalRooms` below existing future `reservedRooms` is blocked.
- **Error Scenarios:** `403 NOT_HOTEL_OWNER`, `409 DUPLICATE_ROOM_TYPE_NAME`, `409 INVENTORY_BELOW_RESERVED`.
- **Dependencies:** Modules 3, 6 (`room_types`, `daily_room_inventory`).
- **Acceptance Criteria:** Manager cannot reduce `totalRooms` from 5 to 2 if 3 rooms are already reserved on a future night.

### Module 6: Room Availability Management
- **Description:** Daily inventory engine (`daily_room_inventory`) tracking `totalRooms`, `reservedRooms`, `priceOverride`, and `isClosed`, plus public availability check and manager overrides.
- **Business Objective:** Guarantee accurate real-time availability and prevent overselling.
- **Actors:** Public/Customer (read), Assigned Hotel Manager/Admin (write).
- **Input:** `roomTypeId`, `checkIn`, `checkOut`, `rooms`, `guests` (or manager override range + price/closed flag).
- **Output:** Per-night availability and authoritative total price breakdown.
- **Business & Validation Rules:** Half-open interval `[checkIn, checkOut)`. If any night has `isClosed = true` or `(totalRooms - reservedRooms) < rooms`, availability is `false`.
- **Error Scenarios:** `400 INVALID_DATE_RANGE`, `404 ROOM_TYPE_NOT_FOUND`, `409 INVENTORY_BELOW_RESERVED`.
- **Dependencies:** Modules 5, 7 (`daily_room_inventory`).
- **Acceptance Criteria:** Back-to-back stays (`Dec 10–13` and `Dec 13–15`) do not conflict; closed night marks date range unavailable.

### Module 7: Booking and Reservation Management
- **Description:** Transactional booking creation with 15-minute inventory hold, idempotency protection, booking history, and detail retrieval.
- **Business Objective:** Safely reserve inventory while user completes checkout.
- **Actors:** Customer, Assigned Hotel Manager, Admin.
- **Input:** `hotelId`, `roomTypeId`, `checkIn`, `checkOut`, `quantity`, `guestsCount`, `specialRequests`, `Idempotency-Key`.
- **Output:** `Booking` (`PENDING_PAYMENT`) with `bookingReference`, `expiresAt`, and `BookingItems`.
- **Business & Validation Rules:** `SELECT ... FOR UPDATE` locks `daily_room_inventory` rows in `ORDER BY date ASC`; server computes `totalAmount` from nightly rates; hold expires after 15 minutes if unpaid; duplicate `Idempotency-Key` with identical payload replays existing booking.
- **Error Scenarios:** `409 INSUFFICIENT_INVENTORY`, `409 IDEMPOTENCY_KEY_REUSE_MISMATCH`, `400 CAPACITY_EXCEEDED`.
- **Dependencies:** Modules 5, 6, 8, 13.
- **Acceptance Criteria:** Under 10 concurrent booking requests for 1 remaining room, **exactly 1 succeeds (`201`) and 9 fail (`409`)**, and `reserved_rooms` never exceeds `total_rooms`.

### Module 8: Payment Management (Simulated Gateway)
- **Description:** Initiates and verifies simulated payments, linking payment success atomically to booking confirmation.
- **Business Objective:** Model realistic checkout state transitions and prevent duplicate charges.
- **Actors:** Owner Customer, Admin (read).
- **Input:** `bookingId`, `method`, `Idempotency-Key`, verification `outcome` (`SUCCESS` | `FAILED`).
- **Output:** `Payment` record (`PENDING`/`SUCCESS`/`FAILED`) and updated `Booking` (`CONFIRMED` on success).
- **Business & Validation Rules:** Only non-expired `PENDING_PAYMENT` bookings owned by caller can be paid; partial unique index blocks >1 `SUCCESS`/`REFUNDED` payment per booking; server uses `booking.totalAmount` directly.
- **Error Scenarios:** `409 BOOKING_EXPIRED`, `409 BOOKING_ALREADY_PAID`, `402 PAYMENT_FAILED`.
- **Dependencies:** Modules 7, 13 (`payments`, `bookings`).
- **Acceptance Criteria:** Payment verification after `expiresAt` is rejected (`409 BOOKING_EXPIRED`); double-clicking verify never creates two `SUCCESS` charges.

### Module 9: Booking Cancellation and Refund Simulation
- **Description:** Cancels eligible unpaid or confirmed bookings, restores `daily_room_inventory`, and records simulated refunds.
- **Business Objective:** Maintain inventory accuracy on cancellations and enforce cancellation cutoff rules.
- **Actors:** Owner Customer, Assigned Hotel Manager, Admin.
- **Input:** `bookingId`, `reason`.
- **Output:** Updated `Booking` (`CANCELLED`) and `Payment` (`REFUNDED` if previously paid).
- **Business & Validation Rules:** Customers can cancel `CONFIRMED` bookings up to **24 hours before `checkIn` (`00:00` UTC)**; Managers/Admins can force-cancel before `checkOut` (restoring future nights `date >= CURRENT_DATE` only); `COMPLETED`/`EXPIRED`/`CANCELLED` bookings cannot be cancelled.
- **Error Scenarios:** `409 CANCELLATION_WINDOW_EXPIRED`, `409 INVALID_STATUS_TRANSITION`, `403 FORBIDDEN`.
- **Dependencies:** Modules 6, 7, 8, 13.
- **Acceptance Criteria:** Cancelling a 2-room booking immediately restores `reserved_rooms -= 2` for those nights and sets payment `status = REFUNDED`.

### Module 10: Reviews and Ratings *(Secondary MVP if time permits)*
- **Description:** Allows customers to rate (`1..5`) and review a hotel strictly after a `COMPLETED` stay.
- **Business Objective:** Provide trustworthy, verified social proof.
- **Actors:** Owner Customer (create/delete own), Public (read), Admin (moderate).
- **Input:** `rating`, `title`, `comment`.
- **Output:** `Review` record + updated `hotels.avgRating` & `reviewCount`.
- **Business & Validation Rules:** Exactly 1 review per `bookingId`; `booking.status` must be `COMPLETED`; updates hotel rating aggregates transactionally.
- **Error Scenarios:** `409 STAY_NOT_COMPLETED`, `409 REVIEW_ALREADY_EXISTS`, `403 NOT_BOOKING_OWNER`.
- **Dependencies:** Modules 3, 7 (`reviews`, `hotels`).
- **Acceptance Criteria:** Unconfirmed/cancelled bookings cannot submit reviews; deleting a review recalculates `avgRating` accurately.

### Module 11: Hotel Manager Dashboard
- **Description:** Dedicated endpoints for managers to view their properties, incoming bookings, mark stays `COMPLETED`, and view occupancy/revenue metrics.
- **Business Objective:** Give property managers operational visibility scoped strictly to their assigned hotels.
- **Actors:** Hotel Manager.
- **Input:** Optional `hotelId`, `status`, `fromDate`, `toDate`, pagination.
- **Output:** Scoped bookings list, occupancy %, confirmed revenue, cancellation rate.
- **Business & Validation Rules:** Every query filters by `hotel.managerId === req.user.id`.
- **Error Scenarios:** `403 NOT_HOTEL_OWNER`.
- **Dependencies:** Modules 3, 7, 14.
- **Acceptance Criteria:** Manager A never sees Manager B's hotels, bookings, or revenue stats.

### Module 12: Administrator Dashboard
- **Description:** Platform-wide user management, hotel approval/suspension, booking/payment inspection, and global analytics.
- **Business Objective:** Enable platform governance and operational oversight.
- **Actors:** Admin.
- **Input:** Filters (`role`, `status`, `city`, date range), target `userId`/`hotelId` updates.
- **Output:** Platform listings and KPIs.
- **Business & Validation Rules:** Admin cannot self-deactivate (`targetUserId === req.user.id` rejected); approving hotel sets `status = ACTIVE` and notifies manager.
- **Error Scenarios:** `400 CANNOT_MODIFY_OWN_ADMIN_STATUS`, `404 USER_NOT_FOUND`.
- **Dependencies:** Modules 1, 3, 7, 8, 13, 14.
- **Acceptance Criteria:** Approving a `PENDING_APPROVAL` hotel immediately makes it searchable on `GET /hotels`.

### Module 13: Notifications *(Secondary MVP if time permits)*
- **Description:** In-app notification feed generated automatically by booking, payment, cancellation, expiration, and approval events.
- **Business Objective:** Keep users informed of booking lifecycle changes without blocking API latency on external SMTP.
- **Actors:** Customer, Hotel Manager, Admin.
- **Input:** System domain events; user `notificationId` mark-read action.
- **Output:** Paginated notifications list (`isRead`, `metadata`, `createdAt`).
- **Business & Validation Rules:** Users can only read/mark their own notifications.
- **Dependencies:** Modules 7, 8, 9, 12 (`notifications`).
- **Acceptance Criteria:** Confirming payment creates a `BOOKING_CONFIRMED` notification for the customer.

### Module 14: Reporting and Analytics
- **Description:** Computes occupancy percentage, confirmed revenue, booking counts by status, and platform GMV using SQL aggregations.
- **Business Objective:** Provide actionable business metrics for managers and admins.
- **Actors:** Hotel Manager (scoped), Admin (global).
- **Input:** `fromDate`, `toDate`, optional `hotelId`.
- **Output:** Aggregated KPI JSON payload.
- **Business & Validation Rules:** Revenue sums `CONFIRMED` + `COMPLETED` bookings (excluding `CANCELLED`/`EXPIRED`/`PENDING_PAYMENT`); occupancy = `(SUM(reserved_rooms) / NULLIF(SUM(total_rooms), 0)) * 100`.
- **Dependencies:** Modules 6, 7, 8.
- **Acceptance Criteria:** Cancelled or expired bookings never inflate confirmed revenue metrics.

---

## 9. Core Business Rules Summary

1. **BR-01 Half-Open Stays:** Stay `[checkIn, checkOut)` occupies nights `checkIn` through `checkOut - 1`. Minimum stay = 1 night; maximum stay = 30 nights per booking.
2. **BR-02 Guest Capacity:** `roomType.maxGuests * quantity >= guestsCount`.
3. **BR-03 Server-Authoritative Pricing:** Total amount is always computed server-side from `daily_room_inventory.price_override ?? room_types.base_price` per night × `quantity`.
4. **BR-04 Hold TTL:** Unpaid `PENDING_PAYMENT` bookings expire after **15 minutes**.
5. **BR-05 Cancellation Cutoff:** Customers may cancel `CONFIRMED` bookings up to **24 hours prior to `checkIn` (`00:00` UTC)** for a full simulated refund.
6. **BR-06 Public Visibility:** Only hotels with `status = ACTIVE` and active `roomTypes` are visible in public search.
7. **BR-07 Verified Reviews:** Only `COMPLETED` bookings can be reviewed, once per booking.

---

## 10. User Workflows

### 10.1 Customer End-to-End Booking Flow
```mermaid
flowchart TD
    A["Search Hotels (city, dates, guests, rooms)"] --> B["View Hotel & Room Availability"]
    B --> C["POST /bookings (Idempotency-Key)"]
    C --> D["Server locks daily_room_inventory & creates 15m Hold"]
    D --> E["POST /payments/initiate"]
    E --> F["POST /payments/:id/verify"]
    F -->|SUCCESS before expiresAt| G["Booking CONFIRMED + Notification"]
    F -->|FAILED before expiresAt| H["Payment FAILED (Retry allowed until expiresAt)"]
    D -->|15m elapsed unpaid| I["Sweeper marks EXPIRED & restores inventory"]
    G -->|Before 24h cutoff| J["Customer Cancels -> CANCELLED + REFUNDED + Inventory restored"]
```

### 10.2 Hotel Manager Workflow
1. Authenticate as `HOTEL_MANAGER` → Create hotel (`PENDING_APPROVAL`).
2. Once Admin approves (`ACTIVE`), add `RoomTypes` (`basePrice`, `totalRooms`, `maxGuests`).
3. Optionally configure seasonal prices or stop-sells via `PUT /rooms/:roomTypeId/inventory`.
4. Monitor incoming reservations (`GET /manager/bookings`), mark arrived/finished stays `COMPLETED`, and review occupancy/revenue (`GET /manager/analytics`).

### 10.3 Administrator Workflow
1. Authenticate as `ADMIN` → Review `PENDING_APPROVAL` hotels (`GET /admin/hotels`).
2. Approve (`ACTIVE`) or suspend (`SUSPENDED`) hotels.
3. Manage users/promote `HOTEL_MANAGER` accounts (`PATCH /admin/users/:userId`).
4. Audit all bookings, payments, and platform analytics.

---

## 11. Booking Lifecycle & Concurrency
Refer to the full state machine, `SELECT ... FOR UPDATE` locking algorithm, lazy inventory initialization, hold expiration sweeper, and idempotency rules in [booking-workflow.md](./booking-workflow.md).

---

## 12. System Architecture
Refer to the modular monolith diagram, layer boundaries, request lifecycle, and Engineering Decision Log in [architecture.md](./architecture.md).

---

## 13. Database Design & 14. ER Diagram
Refer to the 12-entity PostgreSQL + Prisma relational specification, indexes, `CHECK` constraints, and Mermaid ER diagram in [database-design.md](./database-design.md).

---

## 15. API Specification
Refer to all 40+ `/api/v1` endpoints, JSON request/response payloads, validation rules, and pagination conventions in [api-specification.md](./api-specification.md).

---

## 16. Authentication and Security
Refer to the dual-token storage strategy, refresh rotation/theft detection, Argon2id config, RBAC + ownership checks, and threat mitigation matrix in [security.md](./security.md).

---

## 17. Non-Functional Requirements

| Category | Measurable / Testable Requirement |
| :--- | :--- |
| **Performance** | Health check `< 50 ms`; indexed search & single-resource reads `< 300 ms` p95 under normal dev/staging load (100 concurrent users); booking transaction `< 500 ms` p95. |
| **Scalability** | Stateless JWT access auth + PostgreSQL connection pooling allow horizontal API scaling later; pagination capped at `limit <= 50` protects memory and DB I/O. |
| **Availability & Reliability** | Render health checks monitor `GET /api/v1/health` (DB `SELECT 1`); graceful shutdown drains active HTTP requests before disconnecting Prisma; availability SLA depends on chosen Render/Neon tier (no artificial 99.99% claim on free/starter tiers). |
| **Data Integrity** | Zero overselling verified by `CHECK (reserved_rooms <= total_rooms)`, transactional row locks, and DB partial unique indexes on payments and idempotency keys. |
| **Security** | Argon2id password hashing, 15m JWTs, `HttpOnly` rotating refresh tokens, Zod strict validation, rate limiting, Helmet headers, zero secrets in git/logs. |
| **Maintainability** | Modular domain folders (`routes/validators/controllers/services/repositories`), ESLint/Prettier conventions, Swagger/OpenAPI spec, and >80% critical-path test coverage. |
| **Observability** | Structured JSON logs via Pino with `X-Request-Id` correlation and sensitive header/field redaction. |

---

## 18. Error Handling

### Standard Error Response Structure
Every non-2xx response uses the uniform JSON envelope defined in [api-specification.md](./api-specification.md) (`success: false`, `error: { code, message, details? }`, `meta: { requestId }`).

### Standard Error Catalog

| Error Code | HTTP Status | Trigger Scenario |
| :--- | :---: | :--- |
| `VALIDATION_ERROR` | `400` | Zod schema validation failure (invalid UUID, missing field, bad format) |
| `INVALID_DATE_RANGE` | `400` | `checkOut <= checkIn`, `checkIn < today`, or stay > 30 nights |
| `CAPACITY_EXCEEDED` | `400` | `guestsCount > roomType.maxGuests * quantity` |
| `INVALID_CREDENTIALS` | `401` | Wrong email or password on login |
| `TOKEN_EXPIRED` / `UNAUTHORIZED` | `401` | Missing, malformed, or expired access/refresh token |
| `TOKEN_REUSE_DETECTED` | `401` | Replayed revoked refresh token (entire session family revoked) |
| `PAYMENT_FAILED` | `402` | Simulated gateway returned failure |
| `FORBIDDEN` / `NOT_HOTEL_OWNER` / `NOT_BOOKING_OWNER` | `403` | Role mismatch or ownership/IDOR check failure |
| `HOTEL_NOT_FOUND` / `ROOM_NOT_FOUND` / `BOOKING_NOT_FOUND` | `404` | Resource missing or non-`ACTIVE` hotel queried publicly |
| `EMAIL_ALREADY_EXISTS` | `409` | Duplicate registration email |
| `INSUFFICIENT_INVENTORY` | `409` | Requested rooms exceed available inventory on ≥ 1 night |
| `BOOKING_EXPIRED` | `409` | Attempted payment after 15-minute hold `expiresAt` |
| `BOOKING_ALREADY_PAID` | `409` | Attempted duplicate payment for an already confirmed booking |
| `IDEMPOTENCY_KEY_REUSE_MISMATCH` | `409` | Same `Idempotency-Key` sent with different booking payload |
| `CANCELLATION_WINDOW_EXPIRED` | `409` | Customer attempted cancel past 24-hour pre-check-in cutoff |
| `INVALID_STATUS_TRANSITION` | `409` | Illegal booking or hotel state transition |
| `INVENTORY_BELOW_RESERVED` | `409` | Manager tried lowering `totalRooms` below existing reservations |
| `RATE_LIMIT_EXCEEDED` | `429` | Too many requests from client IP |
| `INTERNAL_SERVER_ERROR` | `500` | Unexpected unhandled error (stack trace hidden in production) |
| `SERVICE_UNAVAILABLE` | `503` | PostgreSQL connectivity check failed on `/health` |

---

## 19. Testing Strategy

1. **Unit Tests (Vitest):** Money/cents math, date-night generation, overlap predicate, cancellation cutoff eligibility, price calculation, `AppError` mapping.
2. **Integration Tests (Vitest + Supertest against real Test PostgreSQL DB):**
   - Auth flow: register, login, refresh rotation, token reuse theft revocation, logout.
   - RBAC & IDOR: Customer accessing another customer's booking (`403`); Manager A editing Manager B's hotel (`403`); Customer calling `/admin/*` (`403`).
   - Search & Availability: destination filter, date overlap exclusions, closed nights, amenity filtering, pagination.
   - Booking & Payment Lifecycle: hold creation, simulated failure retry, simulated success confirmation, expired hold rejection, cancellation + refund + inventory restoration.
3. **Concurrency & Race Condition Tests:** Fire `Promise.all` with 10 simultaneous `POST /bookings` requests targeting the last 1–2 rooms; assert **exact** success/409 split and `reserved_rooms <= total_rooms`.
4. **E2E Smoke Tests (Post-Deployment):** Hit live Render URL `/api/v1/health`, register/login, search seeded hotels, complete booking + payment + cancellation flow.

---

## 20. Deployment Requirements

### 20.1 Target Environment
- **Backend Host:** Render Web Service (Node.js runtime).
- **Database:** Neon Managed PostgreSQL (TLS required, `sslmode=require`).

### 20.2 Scripts (`package.json`)
- `dev`: `node --watch src/server.js`
- `build`: `npx prisma generate`
- `start`: `npx prisma migrate deploy && node src/server.js` (or Render build command `npm ci && npx prisma generate && npx prisma migrate deploy` + start `node src/server.js`)
- `test`: `vitest run`

### 20.3 Example Environment Variables (`.env.example`)
```env
NODE_ENV=development
PORT=4000
DATABASE_URL=postgresql://USER:PASSWORD@HOST/stayease?sslmode=require
JWT_ACCESS_SECRET=replace_with_at_least_32_char_random_secret
JWT_ACCESS_EXPIRES_IN=15m
REFRESH_TOKEN_TTL_DAYS=7
CORS_ALLOWED_ORIGINS=http://localhost:5173
HOLD_EXPIRATION_MINUTES=15
LOG_LEVEL=info
```

### 20.4 Production Verification & Backups
- Verify `/api/v1/health` returns `200` with `database: "connected"`.
- Verify Neon automated branching/point-in-time recovery (according to plan tier) and run `prisma migrate deploy` idempotently on deploy.

---

## 21. Assumptions and Constraints

1. **Currency Assumption:** Single currency (`USD` or `INR`, configurable default) in MVP; no multi-currency FX conversion. *(Pending user confirmation on default currency.)*
2. **Timezone & Date Cutoff Assumption:** Booking `checkIn`/`checkOut` dates are calendar `DATE` values; the 24-hour customer cancellation cutoff and hold expiration compare against UTC timestamps (`TIMESTAMPTZ`).
3. **Images Assumption:** Hotel and room `images` store validated HTTPS URL strings in JSONB rather than handling multipart binary uploads to S3/Cloudinary in the 1-day MVP.
4. **Manager-Hotel Relationship Assumption:** Each hotel has one primary `manager_id` (`1:N` — one manager can manage multiple hotels) for simple RBAC ownership checks.
5. **1-Day Build Constraint:** Reviews and Notifications are documented in full here, and implemented after Core Booking + Payment + Manager/Admin + Tests are verified.

---

## 22. Risks and Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Scope overrun in 1-day timeline** | Unfinished or untested booking core | Build & test Auth → Hotels/Rooms → Availability/Booking/Payment → Manager/Admin first; treat Reviews/Notifications as Phase 1.5 if time allows |
| **Cross-origin cookie issues in browser** | `/auth/refresh` fails between localhost/Vercel React & Render API | Explicitly configure `SameSite=None; Secure` in prod + `CORS_ALLOWED_ORIGINS` with `credentials: true` |
| **Render free-tier cold starts / sleep** | Background sweeper pauses while service sleeps | On-demand lazy expiry check before booking/availability OR external ping to `/health`; payment verify strictly enforces `expiresAt > NOW()` regardless of sweeper |
| **Neon connection pool exhaustion** | Prisma throws connection timeouts under concurrent tests | Use Neon pooled connection string (`-pooler`) for app runtime and direct URL (`DIRECT_URL`) for migrations if required |

---

## 23. MVP vs Future Scope

| Feature | 1-Day MVP (Phase 1) | Secondary (Phase 1.5 / If Time Permits) | Future (Phase 2+) |
| :--- | :---: | :---: | :---: |
| Auth (JWT + Rotating Refresh + RBAC) | **Yes** | — | OAuth2 (Google), Email OTP verification |
| Hotel & Room CRUD + Admin Approval | **Yes** | — | Binary image uploads (S3/Cloudinary) |
| Date-Aware Search & Filters | **Yes** | — | Geo-radius search (PostGIS), ElasticSearch |
| Daily Inventory + Pessimistic Booking Hold | **Yes** | — | Dynamic yield-management pricing rules |
| Simulated Payment & Refund | **Yes** | — | Stripe / Razorpay webhooks |
| Manager & Admin Dashboards + Analytics | **Yes** | — | Exportable CSV/PDF financial reports |
| Verified Reviews & Ratings | — | **Yes** | Manager review replies, photo reviews |
| In-App Notifications | — | **Yes** | Transactional SMTP emails (Resend/SendGrid) |

---

## 24. Acceptance Criteria (Critical Workflows)

1. **Zero Overselling:** Executing 10 concurrent booking requests for a room type with `available = 1` produces **1** `201 Created` and **9** `409 INSUFFICIENT_INVENTORY` responses; `daily_room_inventory.reserved_rooms <= total_rooms`.
2. **Hold Expiration:** A `PENDING_PAYMENT` booking left unpaid past `expires_at` transitions to `EXPIRED`, restores `reserved_rooms`, and rejects late payment verification with `409 BOOKING_EXPIRED`.
3. **Idempotency:** Sending the same `POST /bookings` request twice with the same `Idempotency-Key` creates **only 1** booking and deducts inventory **only once**.
4. **Authorization Isolation:** Customers cannot read/cancel others' bookings; Managers cannot mutate hotels they do not manage; non-Admins receive `403` on `/api/v1/admin/*`.
5. **Live Deployment:** Deployed Render service passes `/api/v1/health` against Neon PostgreSQL and executes end-to-end API flows successfully.

---

## 25. Glossary

- **Half-Open Interval `[checkIn, checkOut)`:** Date convention where `checkIn` night is occupied and `checkOut` morning is vacated, allowing same-day turnover.
- **Idempotency Key:** Client-generated unique header ensuring network retries execute a mutating operation at most once.
- **Pessimistic Row Locking (`SELECT ... FOR UPDATE`):** PostgreSQL lock blocking concurrent writers on selected inventory rows until the active transaction commits or rolls back.
- **Room Type:** A category of identical rooms (e.g., *Deluxe King*, 10 units), distinct from physical room numbers (*Room 304*).
- **Token Family:** Group of rotated refresh tokens originating from a single login session, revoked together if token reuse is detected.
