# StayEase — Database Design Specification

> **Status:** Draft Blueprint (Pending Approval)  
> **DBMS:** PostgreSQL 16+  
> **ORM:** Prisma ORM (`@prisma/client`)  
> **Related Docs:** [SRS.md](./SRS.md) | [booking-workflow.md](./booking-workflow.md) | [architecture.md](./architecture.md)

---

## 1. Why PostgreSQL + Prisma ORM

| Criterion | Why PostgreSQL Fits StayEase |
| :--- | :--- |
| **ACID Transactions & Row Locking** | Prevents double-booking via `BEGIN ... SELECT ... FOR UPDATE ... COMMIT` over `daily_room_inventory` rows. |
| **Check & Exclusion Constraints** | Enforces non-negative, non-oversold inventory at the storage layer (`CHECK (reserved_rooms >= 0 AND reserved_rooms <= total_rooms)`). |
| **Relational Integrity** | Enforces foreign keys across `users`, `hotels`, `room_types`, `bookings`, `booking_items`, and `payments`. |
| **Composite & Partial Indexes** | Enables fast date-range inventory lookups, destination filtering, and partial unique indexes (e.g., active idempotency keys, one active review per booking). |
| **Prisma ORM Trade-off** | Gives type-safe client queries, declarative migrations (`prisma migrate`), and `$transaction` support. For pessimistic row locking (`SELECT ... FOR UPDATE`), Prisma requires `prisma.$queryRaw` inside `prisma.$transaction`, which is clean and explicit. |

---

## 2. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : "owns"
    USERS ||--o{ HOTELS : "manages (HOTEL_MANAGER)"
    USERS ||--o{ BOOKINGS : "places (CUSTOMER)"
    USERS ||--o{ REVIEWS : "writes"
    USERS ||--o{ NOTIFICATIONS : "receives"

    HOTELS ||--o{ ROOM_TYPES : "offers"
    HOTELS ||--o{ HOTEL_AMENITIES : "has"
    HOTELS ||--o{ BOOKINGS : "receives"
    HOTELS ||--o{ REVIEWS : "receives"

    AMENITIES ||--o{ HOTEL_AMENITIES : "linked_via"

    ROOM_TYPES ||--o{ DAILY_ROOM_INVENTORY : "tracks_per_date"
    ROOM_TYPES ||--o{ BOOKING_ITEMS : "booked_as"

    BOOKINGS ||--|{ BOOKING_ITEMS : "contains"
    BOOKINGS ||--o{ PAYMENTS : "paid_via"
    BOOKINGS ||--o| REVIEWS : "reviewed_by"

    USERS {
        uuid id PK
        string email UK
        string password_hash
        string full_name
        string phone
        enum role
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        uuid family_id
        timestamp expires_at
        timestamp revoked_at
        uuid replaced_by_id FK
        string user_agent
        string ip_address
        timestamp created_at
    }

    HOTELS {
        uuid id PK
        uuid manager_id FK
        string name
        string slug UK
        text description
        string address_line
        string city
        string state
        string country
        string postal_code
        decimal latitude
        decimal longitude
        int star_rating
        decimal avg_rating
        int review_count
        enum status
        jsonb images
        time check_in_time
        time check_out_time
        timestamp created_at
        timestamp updated_at
    }

    AMENITIES {
        uuid id PK
        string name UK
        string slug UK
        string category
        string icon
    }

    HOTEL_AMENITIES {
        uuid hotel_id PK,FK
        uuid amenity_id PK,FK
    }

    ROOM_TYPES {
        uuid id PK
        uuid hotel_id FK
        string name
        text description
        int max_guests
        int total_rooms
        decimal base_price
        string bed_type
        int size_sqm
        text_arr amenities
        jsonb images
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    DAILY_ROOM_INVENTORY {
        uuid id PK
        uuid room_type_id FK
        date date
        int total_rooms
        int reserved_rooms
        decimal price_override
        boolean is_closed
        timestamp updated_at
    }

    BOOKINGS {
        uuid id PK
        string booking_reference UK
        uuid user_id FK
        uuid hotel_id FK
        date check_in
        date check_out
        int nights
        int guests_count
        enum status
        decimal total_amount
        string currency
        string idempotency_key
        string request_hash
        text special_requests
        text cancellation_reason
        timestamp expires_at
        timestamp confirmed_at
        timestamp cancelled_at
        timestamp created_at
        timestamp updated_at
    }

    BOOKING_ITEMS {
        uuid id PK
        uuid booking_id FK
        uuid room_type_id FK
        int quantity
        decimal unit_price_avg
        decimal subtotal
        jsonb nightly_breakdown
    }

    PAYMENTS {
        uuid id PK
        uuid booking_id FK
        uuid user_id FK
        decimal amount
        string currency
        enum status
        enum method
        string provider_tx_id UK
        string idempotency_key UK
        string failure_reason
        decimal refunded_amount
        timestamp paid_at
        timestamp refunded_at
        timestamp created_at
        timestamp updated_at
    }

    REVIEWS {
        uuid id PK
        uuid booking_id PK_UK
        uuid user_id FK
        uuid hotel_id FK
        int rating
        string title
        text comment
        boolean is_visible
        timestamp created_at
        timestamp updated_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        enum type
        string title
        text message
        jsonb metadata
        boolean is_read
        timestamp read_at
        timestamp created_at
    }
```

---

## 3. Enum Definitions

| Enum Name | Values | Usage |
| :--- | :--- | :--- |
| `UserRole` | `CUSTOMER`, `HOTEL_MANAGER`, `ADMIN` | RBAC role assignment on `users.role` |
| `HotelStatus` | `PENDING_APPROVAL`, `ACTIVE`, `INACTIVE`, `SUSPENDED` | Property moderation and visibility lifecycle |
| `BookingStatus` | `PENDING_PAYMENT`, `CONFIRMED`, `CANCELLED`, `EXPIRED`, `COMPLETED` | Reservation lifecycle state machine |
| `PaymentStatus` | `PENDING`, `SUCCESS`, `FAILED`, `REFUNDED` | Simulated payment transaction state |
| `PaymentMethod` | `SIMULATED_CARD`, `SIMULATED_UPI`, `SIMULATED_NETBANKING` | Payment method chosen during checkout |
| `NotificationType` | `BOOKING_CREATED`, `BOOKING_CONFIRMED`, `BOOKING_CANCELLED`, `BOOKING_EXPIRED`, `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `REFUND_PROCESSED`, `HOTEL_APPROVED` | In-app notification categorization |

---

## 4. Detailed Table Specifications

### 4.1 `users`
Stores all platform accounts (customers, hotel managers, administrators).

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Primary identifier |
| `email` | `VARCHAR(255)` | `NOT NULL`, `UNIQUE` | — | Normalized lowercase login email |
| `password_hash` | `TEXT` | `NOT NULL` | — | Argon2id hash (never returned in API responses) |
| `full_name` | `VARCHAR(120)` | `NOT NULL` | — | Display name |
| `phone` | `VARCHAR(20)` | `NULL` | `NULL` | E.164 or local contact phone |
| `role` | `UserRole` | `NOT NULL` | `'CUSTOMER'` | Authorization role |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Soft deactivation / suspension flag |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Last update timestamp |

**Indexes:**
- `idx_users_email` (`UNIQUE` on `email`)
- `idx_users_role_active` on `(role, is_active)`

---

### 4.2 `refresh_tokens`
Supports rotating refresh tokens, theft detection (token family revocation), and explicit logout.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Token record ID |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | — | Token owner |
| `token_hash` | `CHAR(64)` | `NOT NULL`, `UNIQUE` | — | SHA-256 hex digest of opaque refresh token |
| `family_id` | `UUID` | `NOT NULL` | — | Login session family for reuse detection |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | — | Expiration timestamp (e.g., +7 days) |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Set when rotated or logged out |
| `replaced_by_id` | `UUID` | `NULL`, `FK -> refresh_tokens(id)` | `NULL` | Points to successor token upon rotation |
| `user_agent` | `VARCHAR(512)` | `NULL` | `NULL` | Client metadata for audit |
| `ip_address` | `VARCHAR(45)` | `NULL` | `NULL` | IPv4/IPv6 audit field |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Issuance timestamp |

**Indexes:**
- `idx_refresh_tokens_hash` (`UNIQUE` on `token_hash`)
- `idx_refresh_tokens_user_id` on `(user_id)`
- `idx_refresh_tokens_family_id` on `(family_id)`

---

### 4.3 `hotels`
Represents hotel properties listed on StayEase.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Hotel ID |
| `manager_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | — | Assigned `HOTEL_MANAGER` owner |
| `name` | `VARCHAR(160)` | `NOT NULL` | — | Property name |
| `slug` | `VARCHAR(200)` | `NOT NULL`, `UNIQUE` | — | URL-safe unique identifier |
| `description` | `TEXT` | `NOT NULL` | — | Detailed overview |
| `address_line` | `VARCHAR(255)` | `NOT NULL` | — | Street address |
| `city` | `VARCHAR(100)` | `NOT NULL` | — | Normalized city for search |
| `state` | `VARCHAR(100)` | `NULL` | `NULL` | State/province |
| `country` | `VARCHAR(100)` | `NOT NULL` | — | Country |
| `postal_code` | `VARCHAR(20)` | `NULL` | `NULL` | Postal/ZIP code |
| `latitude` | `DECIMAL(9,6)` | `NULL` | `NULL` | Optional geo coordinate |
| `longitude` | `DECIMAL(9,6)` | `NULL` | `NULL` | Optional geo coordinate |
| `star_rating` | `SMALLINT` | `NOT NULL`, `CHECK (star_rating BETWEEN 1 AND 5)` | `3` | Official star class (1–5) |
| `avg_rating` | `DECIMAL(3,2)` | `NOT NULL`, `CHECK (avg_rating BETWEEN 0 AND 5)` | `0.00` | Denormalized customer rating cache |
| `review_count` | `INTEGER` | `NOT NULL`, `CHECK (review_count >= 0)` | `0` | Denormalized review count cache |
| `status` | `HotelStatus` | `NOT NULL` | `'PENDING_APPROVAL'` | Approval & visibility status |
| `images` | `JSONB` | `NOT NULL` | `'[]'::jsonb` | Array of image URLs & captions |
| `check_in_time` | `VARCHAR(5)` | `NOT NULL` | `'14:00'` | Standard check-in time (`HH:mm`) |
| `check_out_time` | `VARCHAR(5)` | `NOT NULL` | `'11:00'` | Standard check-out time (`HH:mm`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Update timestamp |

**Indexes:**
- `idx_hotels_city_status` on `(LOWER(city), status)` (fast destination search)
- `idx_hotels_manager_id` on `(manager_id)`
- `idx_hotels_status_avg_rating` on `(status, avg_rating DESC)`

---

### 4.4 `amenities` & `hotel_amenities`
Master amenity catalog and M:N association with hotels.

**`amenities`**
| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Amenity ID |
| `name` | `VARCHAR(80)` | `NOT NULL`, `UNIQUE` | — | Display name (e.g., `Free Wi-Fi`, `Swimming Pool`) |
| `slug` | `VARCHAR(80)` | `NOT NULL`, `UNIQUE` | — | Filter key (`wifi`, `pool`, `parking`) |
| `category` | `VARCHAR(50)` | `NOT NULL` | `'GENERAL'` | Grouping (`GENERAL`, `WELLNESS`, `DINING`, `BUSINESS`) |
| `icon` | `VARCHAR(60)` | `NULL` | `NULL` | Optional UI icon identifier |

**`hotel_amenities`**
| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `hotel_id` | `UUID` | `PK`, `FK -> hotels(id) ON DELETE CASCADE` | — | Hotel ID |
| `amenity_id` | `UUID` | `PK`, `FK -> amenities(id) ON DELETE CASCADE` | — | Amenity ID |

**Indexes:**
- `idx_hotel_amenities_amenity_hotel` on `(amenity_id, hotel_id)` (speeds up "hotels having ALL selected amenities" queries)

---

### 4.5 `room_types`
Represents bookable room categories inside a hotel (not individual physical room numbers).

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | RoomType ID |
| `hotel_id` | `UUID` | `NOT NULL`, `FK -> hotels(id) ON DELETE CASCADE` | — | Owning hotel |
| `name` | `VARCHAR(120)` | `NOT NULL` | — | Category name (e.g., `Deluxe King`) |
| `description` | `TEXT` | `NOT NULL` | — | Room details |
| `max_guests` | `SMALLINT` | `NOT NULL`, `CHECK (max_guests >= 1)` | `2` | Maximum guest capacity per room |
| `total_rooms` | `INTEGER` | `NOT NULL`, `CHECK (total_rooms >= 1)` | `1` | Physical room count of this category |
| `base_price` | `DECIMAL(10,2)` | `NOT NULL`, `CHECK (base_price > 0)` | — | Default nightly rate |
| `bed_type` | `VARCHAR(60)` | `NULL` | `NULL` | e.g., `1 King Bed`, `2 Twin Beds` |
| `size_sqm` | `INTEGER` | `NULL`, `CHECK (size_sqm > 0)` | `NULL` | Room area in square meters |
| `amenities` | `TEXT[]` | `NOT NULL` | `'{}'` | In-room features (`['AC', 'TV', 'Balcony']`) |
| `images` | `JSONB` | `NOT NULL` | `'[]'::jsonb` | Room image URLs |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Soft delete / bookability toggle |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Update timestamp |

**Constraints & Indexes:**
- `uq_room_types_hotel_name` (`UNIQUE` on `(hotel_id, LOWER(name))`)
- `idx_room_types_hotel_active` on `(hotel_id, is_active)`

---

### 4.6 `daily_room_inventory`
Core concurrency and availability table: **one row per `(room_type_id, date)`**.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Row ID |
| `room_type_id` | `UUID` | `NOT NULL`, `FK -> room_types(id) ON DELETE CASCADE` | — | Room type reference |
| `date` | `DATE` | `NOT NULL` | — | Night date (guest stays night of `date`) |
| `total_rooms` | `INTEGER` | `NOT NULL`, `CHECK (total_rooms >= 0)` | — | Total sellable rooms for this date |
| `reserved_rooms` | `INTEGER` | `NOT NULL`, `CHECK (reserved_rooms >= 0)` | `0` | Held (`PENDING_PAYMENT`) + confirmed rooms |
| `price_override` | `DECIMAL(10,2)` | `NULL`, `CHECK (price_override > 0)` | `NULL` | Optional seasonal/weekend rate |
| `is_closed` | `BOOLEAN` | `NOT NULL` | `false` | Manager stop-sell flag for this night |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Last update timestamp |

**Critical Storage Constraints & Indexes:**
- `uq_inventory_room_type_date` (`UNIQUE` on `(room_type_id, date)`)
- `chk_inventory_no_oversell`: `CHECK (reserved_rooms <= total_rooms)` — hard PostgreSQL safety net against overselling
- `idx_inventory_date_avail` on `(room_type_id, date)` INCLUDE `(total_rooms, reserved_rooms, is_closed, price_override)`

---

### 4.7 `bookings`
Master reservation header record.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Booking UUID |
| `booking_reference` | `VARCHAR(20)` | `NOT NULL`, `UNIQUE` | — | Human-readable code (e.g., `STY-2026-8F4K2A`) |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | — | Customer who booked |
| `hotel_id` | `UUID` | `NOT NULL`, `FK -> hotels(id) ON DELETE RESTRICT` | — | Booked hotel |
| `check_in` | `DATE` | `NOT NULL` | — | Arrival date (inclusive night) |
| `check_out` | `DATE` | `NOT NULL`, `CHECK (check_out > check_in)` | — | Departure date (exclusive night) |
| `nights` | `INTEGER` | `NOT NULL`, `CHECK (nights >= 1)` | — | Computed `(check_out - check_in)` |
| `guests_count` | `INTEGER` | `NOT NULL`, `CHECK (guests_count >= 1)` | — | Total guests |
| `status` | `BookingStatus` | `NOT NULL` | `'PENDING_PAYMENT'` | Lifecycle status |
| `total_amount` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (total_amount >= 0)` | — | Server-computed total price |
| `currency` | `CHAR(3)` | `NOT NULL` | `'USD'` | ISO 4217 currency code |
| `idempotency_key` | `VARCHAR(128)` | `NULL` | `NULL` | Client-supplied key for duplicate protection |
| `request_hash` | `CHAR(64)` | `NULL` | `NULL` | SHA-256 of canonical booking request body |
| `special_requests` | `TEXT` | `NULL` | `NULL` | Optional guest note |
| `cancellation_reason` | `TEXT` | `NULL` | `NULL` | Reason provided on cancellation |
| `expires_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Hold expiration (`NOW() + 15 min` for pending) |
| `confirmed_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Confirmation timestamp |
| `cancelled_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Cancellation timestamp |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Update timestamp |

**Constraints & Indexes:**
- `uq_bookings_user_idempotency` (`UNIQUE` on `(user_id, idempotency_key)` where `idempotency_key IS NOT NULL`)
- `idx_bookings_user_created` on `(user_id, created_at DESC)`
- `idx_bookings_hotel_dates` on `(hotel_id, check_in, check_out, status)`
- `idx_bookings_pending_expiry` (partial index on `(expires_at)` `WHERE status = 'PENDING_PAYMENT'`)

---

### 4.8 `booking_items`
Line items linking a booking to one (or more) room types, quantity, and price snapshot.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Line item ID |
| `booking_id` | `UUID` | `NOT NULL`, `FK -> bookings(id) ON DELETE CASCADE` | — | Parent booking |
| `room_type_id` | `UUID` | `NOT NULL`, `FK -> room_types(id) ON DELETE RESTRICT` | — | Reserved room type |
| `quantity` | `INTEGER` | `NOT NULL`, `CHECK (quantity >= 1)` | — | Number of rooms booked |
| `unit_price_avg` | `DECIMAL(10,2)` | `NOT NULL`, `CHECK (unit_price_avg > 0)` | — | Average nightly rate at booking time |
| `subtotal` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (subtotal >= 0)` | — | `quantity * SUM(nightly_rates)` |
| `nightly_breakdown` | `JSONB` | `NOT NULL` | — | Snapshot `[{ "date": "2026-12-10", "rate": "120.00" }]` |

**Indexes:**
- `uq_booking_items_booking_room` (`UNIQUE` on `(booking_id, room_type_id)`)
- `idx_booking_items_room_type` on `(room_type_id)`

---

### 4.9 `payments`
Records payment attempts, verification, and simulated refunds.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Payment ID |
| `booking_id` | `UUID` | `NOT NULL`, `FK -> bookings(id) ON DELETE RESTRICT` | — | Associated booking |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | — | Payer |
| `amount` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (amount > 0)` | — | Payment amount |
| `currency` | `CHAR(3)` | `NOT NULL` | `'USD'` | Currency |
| `status` | `PaymentStatus` | `NOT NULL` | `'PENDING'` | Payment state |
| `method` | `PaymentMethod` | `NOT NULL` | — | Simulated method |
| `provider_tx_id` | `VARCHAR(100)` | `NULL`, `UNIQUE` | `NULL` | Simulated gateway reference (e.g., `SIM-TXN-...`) |
| `idempotency_key` | `VARCHAR(128)` | `NOT NULL`, `UNIQUE` | — | Prevents duplicate charges |
| `failure_reason` | `TEXT` | `NULL` | `NULL` | Simulated failure reason |
| `refunded_amount` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (refunded_amount >= 0)` | `0.00` | Amount refunded on cancellation |
| `paid_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Timestamp of `SUCCESS` |
| `refunded_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Timestamp of `REFUNDED` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Update timestamp |

**Constraints & Indexes:**
- `uq_payments_one_success_per_booking`: Partial unique index `ON payments(booking_id) WHERE status IN ('SUCCESS', 'REFUNDED')` — guarantees at database level that a booking can never have two successful payments!
- `idx_payments_booking_id` on `(booking_id)`
- `idx_payments_user_id` on `(user_id, created_at DESC)`

---

### 4.10 `reviews`
Verified customer reviews tied strictly to a `COMPLETED` booking.

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Review ID |
| `booking_id` | `UUID` | `NOT NULL`, `UNIQUE`, `FK -> bookings(id) ON DELETE RESTRICT` | — | Guarantees 1 review per completed stay |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT` | — | Author |
| `hotel_id` | `UUID` | `NOT NULL`, `FK -> hotels(id) ON DELETE CASCADE` | — | Reviewed hotel |
| `rating` | `SMALLINT` | `NOT NULL`, `CHECK (rating BETWEEN 1 AND 5)` | — | Star score (1–5) |
| `title` | `VARCHAR(120)` | `NULL` | `NULL` | Short review headline |
| `comment` | `TEXT` | `NULL` | `NULL` | Detailed review text |
| `is_visible` | `BOOLEAN` | `NOT NULL` | `true` | Moderation toggle |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Update timestamp |

**Indexes:**
- `idx_reviews_hotel_visible` on `(hotel_id, is_visible, created_at DESC)`

---

### 4.11 `notifications`
In-app notification feed (plus audit trail for simulated email notifications).

| Column | Type | Constraints | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK` | `gen_random_uuid()` | Notification ID |
| `user_id` | `UUID` | `NOT NULL`, `FK -> users(id) ON DELETE CASCADE` | — | Recipient |
| `type` | `NotificationType` | `NOT NULL` | — | Event category |
| `title` | `VARCHAR(160)` | `NOT NULL` | — | Short heading |
| `message` | `TEXT` | `NOT NULL` | — | Human-readable body |
| `metadata` | `JSONB` | `NOT NULL` | `'{}'::jsonb` | Contextual IDs (`bookingId`, `hotelId`, etc.) |
| `is_read` | `BOOLEAN` | `NOT NULL` | `false` | Read status |
| `read_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | When user read it |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `NOW()` | Creation timestamp |

**Indexes:**
- `idx_notifications_user_unread` on `(user_id, is_read, created_at DESC)`

---

## 5. Normalization & Denormalization Decisions

1. **Third Normal Form (3NF) Core:** User data, hotel metadata, room types, amenities, bookings, booking line items, and payments are cleanly separated so updates never cause anomalies.
2. **Intentional Price Snapshot (`booking_items.nightly_breakdown`, `unit_price_avg`, `subtotal`):** When a hotel manager changes `room_types.base_price` or `daily_room_inventory.price_override` later, historical and confirmed bookings retain their exact contracted price.
3. **Intentional Rating Cache (`hotels.avg_rating`, `hotels.review_count`):** Recomputing `AVG(rating)` across all reviews on every hotel search query is wasteful. Instead, creating/updating/hiding a review updates `avg_rating` and `review_count` inside the same database transaction.
4. **In-Room Amenities as `TEXT[]` vs Join Table:** Hotel-level amenities use normalized `amenities` + `hotel_amenities` because customers filter search results by hotel amenities. Room-level features (`AC`, `Balcony`) are stored on `room_types.amenities` (`TEXT[]`) for display without extra joins.

---

## 6. Transaction & Data Integrity Rules

| Workflow | Transaction Scope | Locking / Integrity Mechanism |
| :--- | :--- | :--- |
| **Create Booking (Hold)** | Lazy-insert `daily_room_inventory` rows → Lock inventory rows → Validate availability & capacity → Increment `reserved_rooms` → Insert `bookings` + `booking_items` | `SELECT ... FROM daily_room_inventory WHERE ... ORDER BY date ASC FOR UPDATE` + `CHECK (reserved_rooms <= total_rooms)` |
| **Verify Payment & Confirm** | Lock `bookings` row → Verify `status = 'PENDING_PAYMENT'` & `expires_at > NOW()` → Insert/update `payments` (`SUCCESS`) → Update `bookings` (`CONFIRMED`) → Insert `notifications` | `SELECT ... FROM bookings WHERE id = $1 FOR UPDATE` + partial unique index on `payments(booking_id)` |
| **Expire Pending Hold** | Lock expired `bookings` (`FOR UPDATE SKIP LOCKED`) → Lock `daily_room_inventory` rows in `(room_type_id, date)` order → Decrement `reserved_rooms` → Set `bookings.status = 'EXPIRED'` | `FOR UPDATE SKIP LOCKED` prevents concurrent sweeper collisions |
| **Cancel & Refund** | Lock `bookings` row → Validate cancellable status & cutoff window → Lock `daily_room_inventory` rows → Decrement `reserved_rooms` → Set `bookings.status = 'CANCELLED'` → Update `payments` (`REFUNDED`) if previously `SUCCESS` | Ordered row locking prevents race between concurrent cancellation and payment confirmation |
| **Room Type `total_rooms` Edit** | Lock `room_types` row & future `daily_room_inventory` rows (`date >= CURRENT_DATE`) → Reject reduction if any date has `reserved_rooms > new_total_rooms` | Prevents manager from reducing capacity below already-sold rooms |
