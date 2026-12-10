# StayEase — REST API Specification (`/api/v1`)

> **Status:** Draft Blueprint (Pending Approval)  
> **Base URL:** `/api/v1`  
> **Content-Type:** `application/json`  
> **Related Docs:** [SRS.md](./SRS.md) | [database-design.md](./database-design.md) | [booking-workflow.md](./booking-workflow.md) | [security.md](./security.md)

---

## 1. Global API Conventions

### 1.1 Standard Response Envelopes

**Success (Single Resource / Action):**
```json
{
  "success": true,
  "data": {},
  "meta": {
    "requestId": "req_01JEG8W2V3K8Q7"
  }
}
```

**Success (Paginated Collection):**
```json
{
  "success": true,
  "data": [],
  "meta": {
    "requestId": "req_01JEG8W2V3K8Q7",
    "pagination": {
      "page": 1,
      "limit": 10,
      "totalItems": 42,
      "totalPages": 5,
      "hasNextPage": true,
      "hasPrevPage": false
    }
  }
}
```

**Error Envelope:**
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "Only 1 room left for the selected dates.",
    "details": [
      { "field": "quantity", "message": "Requested 2 rooms, available 1" }
    ]
  },
  "meta": {
    "requestId": "req_01JEG8W2V3K8Q7"
  }
}
```

### 1.2 Pagination & Filtering Defaults
- `page`: integer `>= 1` (default `1`)
- `limit`: integer `1..50` (default `10`; capped at `50` to prevent memory/query DoS)
- Dates: `YYYY-MM-DD` (ISO 8601 date)
- IDs: UUID v4

### 1.3 Standard Headers
- `Authorization: Bearer <accessToken>` (required for protected endpoints)
- `Idempotency-Key: <uuid-or-random-key>` (required/recommended for `POST /bookings`, `POST /payments/initiate`)
- `X-Request-Id`: echoed or generated per request for log correlation

---

## 2. Endpoint Index

| Module | Method & Path | Role | Auth | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **System** | `GET /api/v1/health` | Public | No | Liveness & PostgreSQL readiness check |
| **Auth** | `POST /api/v1/auth/register` | Public | No | Register a `CUSTOMER` account |
| **Auth** | `POST /api/v1/auth/login` | Public | No | Authenticate & issue access + refresh tokens |
| **Auth** | `POST /api/v1/auth/refresh` | Public (Cookie) | Refresh Token | Rotate refresh token & issue new access token |
| **Auth** | `POST /api/v1/auth/logout` | Any Authenticated | Yes | Revoke current refresh token family |
| **Auth** | `GET /api/v1/auth/me` | Any Authenticated | Yes | Get authenticated user summary |
| **Users** | `GET /api/v1/users/profile` | Any Authenticated | Yes | Get full user profile |
| **Users** | `PATCH /api/v1/users/profile` | Any Authenticated | Yes | Update own `fullName`, `phone` |
| **Users** | `PATCH /api/v1/users/password` | Any Authenticated | Yes | Change password (revokes all sessions) |
| **Hotels** | `GET /api/v1/hotels` | Public | No | Search & filter active hotels with availability |
| **Hotels** | `GET /api/v1/hotels/:hotelId` | Public | No | Hotel details, amenities & active room types |
| **Hotels** | `POST /api/v1/hotels` | `HOTEL_MANAGER`, `ADMIN` | Yes | Create new hotel property |
| **Hotels** | `PATCH /api/v1/hotels/:hotelId` | Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Update hotel info & amenities |
| **Hotels** | `GET /api/v1/amenities` | Public | No | List master amenities catalog |
| **Rooms** | `GET /api/v1/hotels/:hotelId/rooms` | Public | No | List room types for a hotel |
| **Rooms** | `POST /api/v1/hotels/:hotelId/rooms` | Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Add room type to hotel |
| **Rooms** | `PATCH /api/v1/rooms/:roomTypeId` | Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Update room type details/base price/capacity |
| **Rooms** | `PATCH /api/v1/rooms/:roomTypeId/status` | Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Activate/deactivate room type |
| **Availability** | `GET /api/v1/availability/check` | Public | No | Check exact availability & nightly price breakdown |
| **Availability** | `PUT /api/v1/rooms/:roomTypeId/inventory` | Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Set daily `priceOverride`, `totalRooms`, `isClosed` |
| **Bookings** | `POST /api/v1/bookings` | `CUSTOMER` | Yes | Create `PENDING_PAYMENT` booking + hold inventory |
| **Bookings** | `GET /api/v1/bookings` | `CUSTOMER` | Yes | List customer's own booking history |
| **Bookings** | `GET /api/v1/bookings/:bookingId` | Owner `CUSTOMER`, Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | View individual booking details |
| **Bookings** | `POST /api/v1/bookings/:bookingId/cancel` | Owner `CUSTOMER`, Assigned `HOTEL_MANAGER`, `ADMIN` | Yes | Cancel eligible booking & restore inventory |
| **Payments** | `POST /api/v1/payments/initiate` | Owner `CUSTOMER` | Yes | Initiate simulated payment for pending booking |
| **Payments** | `POST /api/v1/payments/:paymentId/verify` | Owner `CUSTOMER` | Yes | Verify simulated payment & confirm booking |
| **Payments** | `GET /api/v1/payments/:paymentId` | Owner `CUSTOMER`, `ADMIN` | Yes | Get payment details |
| **Reviews** | `GET /api/v1/hotels/:hotelId/reviews` | Public | No | List visible reviews for a hotel |
| **Reviews** | `POST /api/v1/bookings/:bookingId/reviews` | Owner `CUSTOMER` | Yes | Submit rating/review after `COMPLETED` stay |
| **Reviews** | `DELETE /api/v1/reviews/:reviewId` | Owner `CUSTOMER`, `ADMIN` | Yes | Remove/hide review & recalculate hotel rating |
| **Manager** | `GET /api/v1/manager/hotels` | `HOTEL_MANAGER` | Yes | List hotels assigned to current manager |
| **Manager** | `GET /api/v1/manager/bookings` | `HOTEL_MANAGER` | Yes | List reservations for manager's hotels |
| **Manager** | `PATCH /api/v1/manager/bookings/:bookingId/status` | Assigned `HOTEL_MANAGER` | Yes | Mark confirmed stay as `COMPLETED` |
| **Manager** | `GET /api/v1/manager/analytics` | `HOTEL_MANAGER` | Yes | Occupancy & revenue stats for manager's hotels |
| **Admin** | `GET /api/v1/admin/users` | `ADMIN` | Yes | List & filter all users |
| **Admin** | `PATCH /api/v1/admin/users/:userId` | `ADMIN` | Yes | Update user `role` or `isActive` |
| **Admin** | `GET /api/v1/admin/hotels` | `ADMIN` | Yes | List all hotels including `PENDING_APPROVAL` |
| **Admin** | `PATCH /api/v1/admin/hotels/:hotelId/status` | `ADMIN` | Yes | Approve, deactivate, or suspend hotel |
| **Admin** | `GET /api/v1/admin/bookings` | `ADMIN` | Yes | View all platform bookings |
| **Admin** | `GET /api/v1/admin/payments` | `ADMIN` | Yes | View all platform payment records |
| **Admin** | `GET /api/v1/admin/analytics` | `ADMIN` | Yes | Platform-wide KPIs & revenue summary |
| **Notifications** | `GET /api/v1/notifications` | Any Authenticated | Yes | List user's notifications |
| **Notifications** | `PATCH /api/v1/notifications/:notificationId/read` | Owner | Yes | Mark notification as read |

---

## 3. Detailed Module Specifications

### 3.1 System Health

#### `GET /api/v1/health`
- **Purpose:** Verify API process health and PostgreSQL connectivity (used by Render health checks).
- **Auth:** None | **Role:** Public
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "database": "connected",
    "uptimeSeconds": 1420,
    "timestamp": "2026-12-08T11:30:00.000Z"
  }
}
```
- **Error Response (`503 Service Unavailable`):** Returned if `SELECT 1` against PostgreSQL fails.

---

### 3.2 Authentication APIs

#### `POST /api/v1/auth/register`
- **Purpose:** Register a new `CUSTOMER` account. (Public signup cannot assign `ADMIN` or `HOTEL_MANAGER` — privilege escalation prevention.)
- **Auth:** None
- **Validation Rules:**
  - `email`: valid email, trimmed & lowercased, max 255 chars.
  - `password`: min 8 chars, max 128 chars, must contain uppercase, lowercase, and digit/symbol.
  - `fullName`: 2–120 chars.
  - `phone`: optional, 7–20 chars.
- **Request Body:**
```json
{
  "email": "ananya@example.com",
  "password": "StrongPassword!123",
  "fullName": "Ananya Sharma",
  "phone": "+919876543210"
}
```
- **Success Response (`201 Created`):** Sets `HttpOnly` `refreshToken` cookie and returns access token + safe user object (no `passwordHash`).
```json
{
  "success": true,
  "data": {
    "user": {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "email": "ananya@example.com",
      "fullName": "Ananya Sharma",
      "role": "CUSTOMER"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```
- **Errors:** `400 VALIDATION_ERROR`, `409 EMAIL_ALREADY_EXISTS`.

#### `POST /api/v1/auth/login`
- **Purpose:** Verify credentials with Argon2id and issue short-lived JWT access token + rotating refresh cookie.
- **Auth:** None | **Rate Limit:** Strict (e.g., 10 attempts / 15 min per IP+email).
- **Request Body:** `{ "email": "ananya@example.com", "password": "StrongPassword!123" }`
- **Success Response (`200 OK`):** Same structure as `/register` + `Set-Cookie: refreshToken=...; HttpOnly; Secure; SameSite=...`.
- **Errors:** `401 INVALID_CREDENTIALS` (generic message for both wrong email and wrong password), `403 ACCOUNT_SUSPENDED` (if `isActive = false`).

#### `POST /api/v1/auth/refresh`
- **Purpose:** Rotate refresh token from `HttpOnly` cookie and issue a fresh access token.
- **Business Logic:** Looks up SHA-256 hash of cookie token. If token is already `revokedAt !== null`, **token reuse theft is detected** and the entire `familyId` is revoked immediately (`401 TOKEN_REUSE_DETECTED`).
- **Success Response (`200 OK`):** `{ "success": true, "data": { "accessToken": "..." } }` + new `Set-Cookie`.
- **Errors:** `401 MISSING_REFRESH_TOKEN`, `401 INVALID_OR_EXPIRED_REFRESH_TOKEN`, `401 TOKEN_REUSE_DETECTED`.

#### `POST /api/v1/auth/logout`
- **Purpose:** Revoke active refresh token (or entire family) and clear cookie.
- **Auth:** Bearer Access Token (or refresh cookie).
- **Success Response (`200 OK`):** `{ "success": true, "data": { "message": "Logged out successfully" } }`.

#### `GET /api/v1/auth/me`
- **Purpose:** Return current authenticated user profile summary.
- **Auth:** Required (`CUSTOMER`, `HOTEL_MANAGER`, `ADMIN`).
- **Success Response (`200 OK`):** `{ "success": true, "data": { "id": "...", "email": "...", "fullName": "...", "role": "CUSTOMER" } }`.

---

### 3.3 User APIs

#### `GET /api/v1/users/profile` & `PATCH /api/v1/users/profile`
- **Auth:** Required | **Role:** Any authenticated user (operates strictly on `req.user.id`).
- **PATCH Body:** `{ "fullName": "Ananya S.", "phone": "+919876543211" }` (whitelist only; `role`, `isActive`, `email` rejected/ignored).
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`.

#### `PATCH /api/v1/users/password`
- **Auth:** Required
- **Body:** `{ "currentPassword": "...", "newPassword": "..." }`
- **Business Logic:** Verifies `currentPassword`, hashes `newPassword` with Argon2id, updates user, and revokes all active `refresh_tokens` for `userId`.
- **Errors:** `400 VALIDATION_ERROR`, `401 INVALID_CURRENT_PASSWORD`.

---

### 3.4 Hotel Search & Hotel Management APIs

#### `GET /api/v1/hotels`
- **Purpose:** Discover `ACTIVE` hotels matching destination, dates, guest capacity, room quantity, price range, star/customer rating, and amenities.
- **Auth:** None | **Role:** Public
- **Query Parameters:**
  - `city` (string, optional, case-insensitive match)
  - `checkIn` (`YYYY-MM-DD`, optional; required if `checkOut` provided)
  - `checkOut` (`YYYY-MM-DD`, optional; must be `> checkIn`)
  - `guests` (int `>= 1`, default `1`)
  - `rooms` (int `>= 1`, default `1`)
  - `minPrice`, `maxPrice` (decimal `>= 0`)
  - `minRating` (decimal `0..5`)
  - `starRating` (int `1..5` or comma-separated)
  - `amenities` (comma-separated slugs, e.g. `wifi,pool`)
  - `sortBy`: `price_asc` | `price_desc` | `rating_desc` | `newest` (default `rating_desc`)
  - `page`, `limit`
- **Availability Calculation Rule:** When `checkIn` & `checkOut` are provided, a hotel qualifies only if it has at least one active `RoomType` where:
  1. `roomType.maxGuests * rooms >= guests`, AND
  2. For **every night** `d` in `[checkIn, checkOut)`, `(inventory.totalRooms ?? roomType.totalRooms) - (inventory.reservedRooms ?? 0) >= rooms` and `isClosed = false`, AND
  3. The effective nightly price falls within `[minPrice, maxPrice]`.
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": [
    {
      "id": "a1b2c3d4-...",
      "name": "Grand Marina Bay",
      "slug": "grand-marina-bay-goa",
      "city": "Goa",
      "country": "India",
      "starRating": 5,
      "avgRating": 4.75,
      "reviewCount": 32,
      "startingNightlyPrice": "140.00",
      "amenities": ["wifi", "pool", "spa"],
      "thumbnailUrl": "https://example.com/hotel1.jpg"
    }
  ],
  "meta": {
    "pagination": { "page": 1, "limit": 10, "totalItems": 1, "totalPages": 1, "hasNextPage": false, "hasPrevPage": false }
  }
}
```
- **Errors:** `400 INVALID_DATE_RANGE` (`checkOut <= checkIn`, `checkIn < today`, or span `> 30` nights).

#### `GET /api/v1/hotels/:hotelId`
- **Purpose:** Retrieve full hotel profile, amenities, and active room types (with availability/price if `checkIn` & `checkOut` query params are passed).
- **Errors:** `404 HOTEL_NOT_FOUND` (returns 404 if non-`ACTIVE` when requested by public/customer).

#### `POST /api/v1/hotels`
- **Auth:** Required | **Role:** `HOTEL_MANAGER`, `ADMIN`
- **Business Logic:** Creates hotel with `status = 'PENDING_APPROVAL'` (if created by `HOTEL_MANAGER`, `managerId = req.user.id`; if `ADMIN`, `managerId` provided in body and `status` can default to `ACTIVE`). Links valid `amenityIds`.
- **Errors:** `400 VALIDATION_ERROR`, `403 FORBIDDEN`, `404 AMENITY_NOT_FOUND`.

#### `PATCH /api/v1/hotels/:hotelId`
- **Auth:** Required | **Role:** `HOTEL_MANAGER` (must satisfy `hotel.managerId === req.user.id`), `ADMIN`
- **Validation:** Manager cannot self-modify `status` to `ACTIVE` if `PENDING_APPROVAL` or `SUSPENDED` (only Admin approves/suspends).
- **Errors:** `403 NOT_HOTEL_OWNER`, `404 HOTEL_NOT_FOUND`.

---

### 3.5 Room Type & Availability APIs

#### `GET /api/v1/hotels/:hotelId/rooms`
- **Purpose:** List active room types for a hotel.

#### `POST /api/v1/hotels/:hotelId/rooms`
- **Auth:** Required | **Role:** Assigned `HOTEL_MANAGER`, `ADMIN`
- **Request Body:**
```json
{
  "name": "Deluxe Ocean Suite",
  "description": "King bed with sea view balcony",
  "maxGuests": 3,
  "totalRooms": 8,
  "basePrice": 185.00,
  "bedType": "1 King Bed",
  "sizeSqm": 42,
  "amenities": ["AC", "Wi-Fi", "Balcony", "Mini Bar"]
}
```
- **Errors:** `403 NOT_HOTEL_OWNER`, `404 HOTEL_NOT_FOUND`, `409 DUPLICATE_ROOM_TYPE_NAME`.

#### `PATCH /api/v1/rooms/:roomTypeId` & `PATCH /api/v1/rooms/:roomTypeId/status`
- **Auth:** Required | **Role:** Assigned `HOTEL_MANAGER`, `ADMIN`
- **Business Rule:** Reducing `totalRooms` checks future `daily_room_inventory` rows (`date >= CURRENT_DATE`) inside a transaction; rejects with `409 INVENTORY_BELOW_RESERVED` if any date already has `reservedRooms > newTotalRooms`.

#### `GET /api/v1/availability/check`
- **Purpose:** Exact availability and nightly rate breakdown before booking checkout.
- **Query Params:** `roomTypeId` (UUID, required), `checkIn` (`YYYY-MM-DD`, required), `checkOut` (`YYYY-MM-DD`, required), `rooms` (int `>= 1`, default `1`), `guests` (int `>= 1`, default `1`).
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "roomTypeId": "r1b2c3d4-...",
    "available": true,
    "minAvailableRooms": 4,
    "requestedRooms": 2,
    "nights": 2,
    "currency": "USD",
    "nightlyBreakdown": [
      { "date": "2026-12-10", "rate": "185.00", "availableRooms": 5 },
      { "date": "2026-12-11", "rate": "210.00", "availableRooms": 4 }
    ],
    "totalAmount": "790.00"
  }
}
```

#### `PUT /api/v1/rooms/:roomTypeId/inventory`
- **Purpose:** Manager sets date-range overrides (`priceOverride`, `totalRooms`, `isClosed`).
- **Auth:** Required | **Role:** Assigned `HOTEL_MANAGER`, `ADMIN`
- **Body:** `{ "startDate": "2026-12-24", "endDate": "2026-12-26", "priceOverride": 250.00, "isClosed": false }`
- **Rule:** Cannot set `totalRooms < existing.reservedRooms` (`409 INVENTORY_BELOW_RESERVED`).

---

### 3.6 Booking APIs

#### `POST /api/v1/bookings`
- **Purpose:** Validate request, lock `daily_room_inventory` rows, hold inventory for 15 minutes, compute authoritative price, and create `PENDING_PAYMENT` booking.
- **Auth:** Required | **Role:** `CUSTOMER`
- **Headers:** `Idempotency-Key` (optional but strongly recommended; max 128 chars).
- **Request Body:**
```json
{
  "hotelId": "a1b2c3d4-...",
  "roomTypeId": "r1b2c3d4-...",
  "checkIn": "2026-12-10",
  "checkOut": "2026-12-12",
  "quantity": 2,
  "guestsCount": 3,
  "specialRequests": "Late check-in around 9 PM"
}
```
- **Success Response (`201 Created`, or `200 OK` on idempotent replay):**
```json
{
  "success": true,
  "data": {
    "id": "b1b2c3d4-...",
    "bookingReference": "STY-2026-9X4M1P",
    "status": "PENDING_PAYMENT",
    "checkIn": "2026-12-10",
    "checkOut": "2026-12-12",
    "nights": 2,
    "guestsCount": 3,
    "totalAmount": "790.00",
    "currency": "USD",
    "expiresAt": "2026-12-08T11:45:00.000Z",
    "items": [
      {
        "roomTypeId": "r1b2c3d4-...",
        "quantity": 2,
        "unitPriceAvg": "197.50",
        "subtotal": "790.00"
      }
    ]
  }
}
```
- **Errors:** `400 INVALID_DATE_RANGE`, `400 CAPACITY_EXCEEDED`, `404 HOTEL_OR_ROOM_NOT_FOUND`, `409 INSUFFICIENT_INVENTORY`, `409 IDEMPOTENCY_KEY_REUSE_MISMATCH`.

#### `GET /api/v1/bookings`
- **Purpose:** Paginated booking history for authenticated customer (`status` optional filter).

#### `GET /api/v1/bookings/:bookingId`
- **Purpose:** Retrieve full booking details, items, and associated payment status.
- **Authorization:** Customer (`booking.userId === req.user.id`), assigned Hotel Manager (`booking.hotel.managerId === req.user.id`), or `ADMIN`. Returns `403` otherwise.

#### `POST /api/v1/bookings/:bookingId/cancel`
- **Purpose:** Cancel eligible `PENDING_PAYMENT` or `CONFIRMED` booking, restore `daily_room_inventory.reserved_rooms`, and trigger simulated refund if paid.
- **Body:** `{ "reason": "Change of travel plans" }`
- **Errors:** `403 FORBIDDEN`, `404 BOOKING_NOT_FOUND`, `409 CANCELLATION_WINDOW_EXPIRED`, `409 INVALID_STATUS_TRANSITION`.

---

### 3.7 Payment APIs (Simulated Gateway)

#### `POST /api/v1/payments/initiate`
- **Purpose:** Create a `PENDING` payment record for a valid non-expired `PENDING_PAYMENT` booking.
- **Auth:** Required | **Role:** Owner `CUSTOMER`
- **Headers:** `Idempotency-Key` (required, unique per payment attempt)
- **Request Body:**
```json
{
  "bookingId": "b1b2c3d4-...",
  "method": "SIMULATED_CARD"
}
```
- **Success Response (`201 Created`):** Returns `{ "paymentId": "...", "bookingId": "...", "amount": "790.00", "currency": "USD", "status": "PENDING" }`.
- **Errors:** `403 NOT_BOOKING_OWNER`, `404 BOOKING_NOT_FOUND`, `409 BOOKING_EXPIRED`, `409 BOOKING_ALREADY_PAID`.

#### `POST /api/v1/payments/:paymentId/verify`
- **Purpose:** Complete simulated payment verification and atomically transition booking from `PENDING_PAYMENT` to `CONFIRMED`.
- **Auth:** Required | **Role:** Owner `CUSTOMER`
- **Request Body:**
```json
{
  "outcome": "SUCCESS",
  "failureReason": null
}
```
*(In non-production / simulated mode, `outcome` supports `"SUCCESS"` or `"FAILED"` so clients and QA tests can deterministically exercise both branches.)*
- **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "payment": {
      "id": "p1b2c3d4-...",
      "status": "SUCCESS",
      "providerTxId": "SIM-TXN-849201AB",
      "amount": "790.00",
      "paidAt": "2026-12-08T11:32:10.000Z"
    },
    "booking": {
      "id": "b1b2c3d4-...",
      "bookingReference": "STY-2026-9X4M1P",
      "status": "CONFIRMED"
    }
  }
}
```
- **Errors:** `409 BOOKING_EXPIRED` (hold expired before verification), `409 PAYMENT_ALREADY_PROCESSED`, `402 PAYMENT_FAILED` (when simulated failure occurs; booking stays `PENDING_PAYMENT` until `expiresAt`).

#### `GET /api/v1/payments/:paymentId`
- **Auth:** Required | **Role:** Owner `CUSTOMER` or `ADMIN`.

---

### 3.8 Review APIs

#### `GET /api/v1/hotels/:hotelId/reviews`
- **Purpose:** Paginated visible reviews for a hotel (`page`, `limit`, `sortBy=newest|rating_desc`).

#### `POST /api/v1/bookings/:bookingId/reviews`
- **Purpose:** Submit rating (`1..5`) and review for a `COMPLETED` stay owned by the customer.
- **Business Rules:** Booking must belong to `req.user.id`, `booking.status === 'COMPLETED'`, and no existing review for `bookingId`. Updates `hotels.avgRating` and `hotels.reviewCount` inside the same DB transaction.
- **Errors:** `403 NOT_BOOKING_OWNER`, `409 STAY_NOT_COMPLETED`, `409 REVIEW_ALREADY_EXISTS`.

#### `DELETE /api/v1/reviews/:reviewId`
- **Purpose:** Owner customer or Admin hides/deletes review and recalculates `hotels.avgRating` & `reviewCount`.

---

### 3.9 Manager APIs (`/api/v1/manager/*`)

All endpoints require `HOTEL_MANAGER` role and scope strictly to `hotel.managerId === req.user.id`.
- `GET /api/v1/manager/hotels`: List hotels owned by manager (all statuses).
- `GET /api/v1/manager/bookings`: Filterable by `hotelId`, `status`, `fromDate`, `toDate`, `page`, `limit`.
- `PATCH /api/v1/manager/bookings/:bookingId/status`: Allows transitioning `CONFIRMED` → `COMPLETED` on or after `checkIn` date (`409 INVALID_STATUS_TRANSITION` otherwise).
- `GET /api/v1/manager/analytics`: Query params `hotelId` (optional), `fromDate`, `toDate`. Returns total bookings, confirmed revenue, cancellation rate, and occupancy percentage (`reservedRoomNights / totalRoomNights * 100`).

---

### 3.10 Admin APIs (`/api/v1/admin/*`)

All endpoints require `ADMIN` role.
- `GET /api/v1/admin/users`: Filter by `role`, `isActive`, `search` (email/name).
- `PATCH /api/v1/admin/users/:userId`: Update `role` or `isActive` (Admin cannot deactivate themselves!).
- `GET /api/v1/admin/hotels`: Filter by `status`, `city`, `managerId`.
- `PATCH /api/v1/admin/hotels/:hotelId/status`: Transition hotel status (`PENDING_APPROVAL` → `ACTIVE`, `ACTIVE` → `SUSPENDED`/`INACTIVE`, etc.). Emits `HOTEL_APPROVED` notification to manager.
- `GET /api/v1/admin/bookings`: Platform-wide booking explorer with filters.
- `GET /api/v1/admin/payments`: Platform-wide payment & refund ledger.
- `GET /api/v1/admin/analytics`: Total users by role, active hotels, total bookings by status, gross booking volume, refunded volume.

---

### 3.11 Notification APIs

- `GET /api/v1/notifications`: Paginated list for `req.user.id` (filterable by `unreadOnly=true`).
- `PATCH /api/v1/notifications/:notificationId/read`: Marks notification read after checking `notification.userId === req.user.id`.
