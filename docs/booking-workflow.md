# StayEase — Room Availability Engine & Booking Workflow

> **Status:** Draft Blueprint (Pending Approval)  
> **Related Docs:** [database-design.md](./database-design.md) | [api-specification.md](./api-specification.md) | [SRS.md](./SRS.md)

---

## 1. Room Types vs. Physical Room Instances

StayEase deliberately models **Room Types** (categories with a `total_rooms` capacity, e.g., *Deluxe King — 10 rooms*) rather than pre-assigning physical room numbers (*Room 301, Room 302*) during online booking.

- **Why:** If Customer A books Mon–Wed (assigned Room 301) and Customer B books Wed–Fri (assigned Room 302), Customer C requesting Mon–Fri would appear blocked even though 1 room is free every single night.
- **Result:** Online inventory is tracked as a **pool of identical units per `room_type_id` per night**. Physical room assignment is an operational front-desk step at check-in, outside the online reservation engine.

---

## 2. Date Interpretation & Overlap Rule

Hotel stays use **half-open date intervals `[checkIn, checkOut)`**:
- `checkIn`: First occupied night (guest arrives in the afternoon, e.g., `14:00`).
- `checkOut`: Departure morning (guest vacates by `11:00`); **not** an occupied night.
- **Number of nights:** `nights = checkOut - checkIn` (in calendar days).
  - Example: `checkIn = 2026-12-10`, `checkOut = 2026-12-13` → occupies 3 nights: `Dec 10`, `Dec 11`, `Dec 12`.

### Booking Overlap Condition
Two stays `[ExistingCheckIn, ExistingCheckOut)` and `[RequestedCheckIn, RequestedCheckOut)` overlap **if and only if**:

```sql
ExistingCheckIn < RequestedCheckOut AND ExistingCheckOut > RequestedCheckIn
```

- Back-to-back stays (`Dec 10–13` and `Dec 13–15`): `Dec 10 < Dec 15` (true) AND `Dec 13 > Dec 13` (false) → **No overlap**.
- Partial overlap (`Dec 10–13` and `Dec 12–14`): `Dec 10 < Dec 14` (true) AND `Dec 12 < Dec 13` (true) → **Overlap**.

---

## 3. Daily Inventory Model (`daily_room_inventory`)

Each row in `daily_room_inventory` tracks capacity for one `(room_type_id, date)`:
- `total_rooms`: Sellable count for that night (initialized from `room_types.total_rooms`).
- `reserved_rooms`: Sum of rooms held by active `PENDING_PAYMENT` bookings (`expires_at > NOW()`) and `CONFIRMED` bookings.
- `is_closed`: Stop-sell flag controllable by the Hotel Manager.
- `price_override`: Optional date-specific nightly rate (falls back to `room_types.base_price`).

### Availability Formula for a Multi-Night Stay
For requested range `[checkIn, checkOut)` (`N` nights) and `quantity` rooms:

$$\text{available\_for\_night}(d) = \begin{cases} 0 & \text{if } \text{is\_closed}(d) = \text{true} \\ \text{total\_rooms}(d) - \text{reserved\_rooms}(d) & \text{otherwise} \end{cases}$$

$$\text{max\_bookable\_rooms} = \min_{d \in [\text{checkIn}, \text{checkOut})} \text{available\_for\_night}(d)$$

The request is **available** if and only if `max_bookable_rooms >= quantity` and `quantity * room_type.max_guests >= guestsCount`.

### Lazy Inventory Initialization
Rather than pre-generating 365+ days × thousands of room types upfront, rows in `daily_room_inventory` are lazily initialized when:
1. A manager overrides pricing/inventory for specific dates, **or**
2. A booking transaction touches `[checkIn, checkOut)` using:
   ```sql
   INSERT INTO daily_room_inventory (id, room_type_id, date, total_rooms, reserved_rooms)
   SELECT gen_random_uuid(), $1, d::date, $2, 0
   FROM generate_series($3::date, ($4::date - INTERVAL '1 day')::date, INTERVAL '1 day') AS d
   ON CONFLICT (room_type_id, date) DO NOTHING;
   ```
   *Note:* For read-only search queries, missing dates simply mean `reserved_rooms = 0` and `total_rooms = room_types.total_rooms` (no writes needed during `GET /hotels` search).

---

## 4. Concurrency Control Strategy (Preventing Overselling)

### Why Optimistic Locking Alone Is Insufficient Under High Contention
Under concurrent bursts (e.g., two customers racing for the last remaining room), optimistic retries cause unnecessary failed transactions across multiple night rows.

### Chosen Strategy: PostgreSQL Pessimistic Row-Level Locking (`SELECT ... FOR UPDATE`) + Check Constraint

Inside a single `READ COMMITTED` PostgreSQL transaction:
1. **Lazy-upsert missing night rows** (`ON CONFLICT DO NOTHING`) for `[checkIn, checkOut)`.
2. **Acquire exclusive row locks in deterministic ascending date order** (to eliminate deadlocks when two transactions overlap on different subsets of dates):
   ```sql
   SELECT id, date, total_rooms, reserved_rooms, price_override, is_closed
   FROM daily_room_inventory
   WHERE room_type_id = $1
     AND date >= $2::date
     AND date < $3::date
   ORDER BY date ASC
   FOR UPDATE;
   ```
3. **Validate in-transaction**:
   - Row count equals `nights` (`checkOut - checkIn`).
   - Every row has `is_closed = false` and `(total_rooms - reserved_rooms) >= requestedQuantity`.
4. **Atomic update** of all locked rows:
   ```sql
   UPDATE daily_room_inventory
   SET reserved_rooms = reserved_rooms + $1,
       updated_at = NOW()
   WHERE room_type_id = $2
     AND date >= $3::date
     AND date < $4::date;
   ```
5. **Database defense-in-depth:** `CHECK (reserved_rooms <= total_rooms)` ensures PostgreSQL rejects any bug that would ever exceed capacity.
6. **Commit**: Lock duration is tiny (a few milliseconds), so non-overlapping room types or hotels are never blocked.

```mermaid
sequenceDiagram
    autonumber
    participant C1 as Customer A
    participant C2 as Customer B
    participant API as Booking Service
    participant DB as PostgreSQL (daily_room_inventory)

    Note over DB: Dec 10–12 has total=1, reserved=0
    par Concurrent Requests for last room
        C1->>API: POST /bookings (Dec 10–12, qty=1)
        C2->>API: POST /bookings (Dec 10–12, qty=1)
    end
    API->>DB: Tx1 BEGIN + SELECT ... FOR UPDATE (Dec 10, 11)
    API->>DB: Tx2 BEGIN + SELECT ... FOR UPDATE (Dec 10, 11)
    Note over DB: Tx1 acquires row locks; Tx2 waits
    DB-->>API: Tx1 reads reserved=0 (avail=1 >= 1)
    API->>DB: Tx1 UPDATE reserved_rooms = 1 + INSERT booking (PENDING_PAYMENT)
    API->>DB: Tx1 COMMIT
    API-->>C1: 201 Created (Booking Hold, 15 min TTL)
    Note over DB: Tx2 unblocks and reads committed reserved=1
    DB-->>API: Tx2 reads reserved=1 (avail=0 < 1)
    API->>DB: Tx2 ROLLBACK
    API-->>C2: 409 Conflict (INSUFFICIENT_INVENTORY)
```

---

## 5. Booking Lifecycle & State Machine

### Statuses
- `PENDING_PAYMENT`: Inventory is temporarily held until `expires_at` (`created_at + 15 minutes`).
- `CONFIRMED`: Payment succeeded before expiration; inventory remains reserved.
- `EXPIRED`: `PENDING_PAYMENT` hold timed out before successful payment; inventory restored.
- `CANCELLED`: Cancelled by Customer (within policy) or Manager/Admin; inventory restored (and simulated refund issued if paid).
- `COMPLETED`: Stay completed (check-out date passed and confirmed booking finalized); eligible for review.

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT : Create Booking (Hold inventory 15m)
    PENDING_PAYMENT --> CONFIRMED : Payment Verified (before expires_at)
    PENDING_PAYMENT --> EXPIRED : Hold TTL elapsed (Sweeper releases inventory)
    PENDING_PAYMENT --> CANCELLED : Customer cancels before paying (Releases inventory)
    CONFIRMED --> CANCELLED : Customer/Manager cancels (Releases inventory + Refund if eligible)
    CONFIRMED --> COMPLETED : Stay checked out / completed
```

### Valid State Transitions

| From | To | Trigger | Inventory Action |
| :--- | :--- | :--- | :--- |
| `NONE` | `PENDING_PAYMENT` | `POST /bookings` | `+quantity` to `reserved_rooms` |
| `PENDING_PAYMENT` | `CONFIRMED` | `POST /payments/:id/verify` (`SUCCESS`) before `expires_at` | No change (hold converts to confirmed) |
| `PENDING_PAYMENT` | `EXPIRED` | Background sweeper (every 60s) when `expires_at <= NOW()` | `-quantity` from `reserved_rooms` |
| `PENDING_PAYMENT` | `CANCELLED` | Customer cancels unpaid hold | `-quantity` from `reserved_rooms` |
| `CONFIRMED` | `CANCELLED` | Customer (before cutoff) or Manager/Admin cancels | `-quantity` from `reserved_rooms` (only if `check_in` not yet passed, or future nights only—see below) |
| `CONFIRMED` | `COMPLETED` | Manager marks completed on/after `check_in`, or scheduled post-checkout job | No change (historical stay) |

---

## 6. End-to-End Booking & Payment Workflow

1. **Search & Select:** Customer searches hotels (`GET /hotels?city=...&checkIn=...&checkOut=...&guests=...&rooms=...`) and views room details + real-time availability.
2. **Pre-Validation:** Backend validates UUIDs, `checkIn >= today` (in hotel/UTC date), `checkOut > checkIn`, `nights <= 30`, `rooms >= 1`, `guests >= 1`, hotel is `ACTIVE`, room type is `isActive = true`, and `guests <= quantity * roomType.maxGuests`.
3. **Idempotency Check:** If `Idempotency-Key` header is supplied, compute `requestHash = SHA256(canonicalBody)`:
   - Existing booking found with same `(userId, idempotencyKey)` and same `requestHash` → return existing booking (`200 OK`, no double hold).
   - Existing booking found with different `requestHash` → return `409 Conflict` (`IDEMPOTENCY_KEY_REUSE_MISMATCH`).
4. **Transactional Hold & Server-Side Pricing:**
   - Lock `daily_room_inventory` rows in `ORDER BY date ASC FOR UPDATE`.
   - Compute nightly rates (`price_override ?? roomType.base_price`) in integer minor units (cents) and sum to `totalAmount`. Client-submitted prices are **never** trusted.
   - Increment `reserved_rooms += quantity`, insert `bookings` (`PENDING_PAYMENT`, `expires_at = NOW() + 15m`) and `booking_items`.
5. **Payment Initiation (`POST /payments/initiate`):**
   - Lock `bookings` row (`FOR UPDATE`).
   - Verify `booking.userId === currentUser.id`, `status === 'PENDING_PAYMENT'`, and `expires_at > NOW()`.
   - Create `payments` record (`PENDING`) with server-sourced `amount = booking.totalAmount` and `idempotencyKey`.
6. **Payment Verification (`POST /payments/:paymentId/verify`):**
   - Lock `payments` and `bookings` rows (`FOR UPDATE`).
   - Re-check `booking.status === 'PENDING_PAYMENT'` and `booking.expires_at > NOW()`.
   - Simulated gateway evaluates outcome (`SIMULATE_SUCCESS`, `SIMULATE_FAILURE`, or deterministic card/outcome flag in test mode).
   - On `SUCCESS`: set `payments.status = 'SUCCESS'`, `bookings.status = 'CONFIRMED'`, `confirmed_at = NOW()`, emit `BOOKING_CONFIRMED` + `PAYMENT_SUCCESS` notifications.
   - On `FAILED`: set `payments.status = 'FAILED'`, keep `bookings.status = 'PENDING_PAYMENT'` (if not expired) so customer can retry payment before `expires_at`.
7. **Hold Expiration (Background Sweeper):**
   - Runs every 60 seconds inside the API process (`setInterval` with overlap guard).
   - Selects up to 50 expired `PENDING_PAYMENT` bookings with `FOR UPDATE SKIP LOCKED`.
   - Locks their `daily_room_inventory` rows, decrements `reserved_rooms`, transitions status to `EXPIRED`, and creates a `BOOKING_EXPIRED` notification.

---

## 7. Cancellation, Inventory Restoration & Refund Rules

| Scenario | Who Can Cancel | Eligibility Rule | Inventory Restoration | Refund Simulation |
| :--- | :--- | :--- | :--- | :--- |
| Unpaid Hold (`PENDING_PAYMENT`) | Customer (owner), Admin | Anytime before `expires_at` | Full `-quantity` on `[checkIn, checkOut)` | None (no payment captured) |
| Paid Booking (`CONFIRMED`) — Free Cancellation | Customer (owner) | Allowed up to **24 hours before `checkIn` (`00:00` UTC or hotel check-in)** *(configurable policy)* | Full `-quantity` on `[checkIn, checkOut)` | Full `100%` simulated refund (`Payment.status = REFUNDED`) |
| Paid Booking (`CONFIRMED`) — Past Cutoff | Customer | Rejected with `400/409 CANCELLATION_WINDOW_EXPIRED` | None | None |
| Force Cancellation | Assigned Hotel Manager or Admin | Before `checkOut` (e.g., property issue) | Decrements `reserved_rooms` for `date >= CURRENT_DATE` (never past nights) | Full `100%` simulated refund |
| `COMPLETED` / `EXPIRED` / `CANCELLED` | Anyone | Rejected (`INVALID_STATUS_TRANSITION`) | None | None |
