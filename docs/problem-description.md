# StayEase — Hotel Booking & Management System (Problem Description)

## 1. Problem Statement
Hospitality platforms face two critical engineering challenges: preventing double-booking/overselling under concurrent checkout traffic, and enforcing strict role boundaries across travelers, hotel managers, and platform administrators. Naive reservation systems that check room counts without database row locks suffer from race conditions, orphaned unpaid holds, and inconsistent pricing.

## 2. Solution Overview
**StayEase** is a production-oriented full-stack web application (Node.js/Express modular monolith + PostgreSQL + Prisma ORM + integrated SPA frontend) built to solve these challenges cleanly:
- **Zero-Overselling Daily Inventory Engine:** Models sellable inventory per `(room_type_id, date)` using half-open `[checkIn, checkOut)` intervals. Booking creation lazily initializes missing night rows, acquires PostgreSQL `SELECT ... FOR UPDATE` row locks in deterministic ascending `date` order to eliminate deadlocks, validates capacity, and enforces `CHECK (reserved_rooms <= total_rooms)` at the storage layer.
- **15-Minute Holds, Idempotency & Expiry Sweeper:** Reservations enter `PENDING_PAYMENT` for 15 minutes with `Idempotency-Key` + `request_hash` deduplication; a background sweeper (`FOR UPDATE SKIP LOCKED`) releases expired holds automatically.
- **Simulated Payments & Refund Lifecycle:** Separates payment initiation and verification, atomically confirms bookings, prevents duplicate charges via a PostgreSQL partial unique index, and restores future-night inventory upon cancellation with simulated refunds.
- **Security & RBAC:** Argon2id password hashing, 15-minute JWT access tokens, rotating `HttpOnly` refresh cookies with token-family reuse theft detection, strict Zod `.strict()` validation, and resource-ownership enforcement across Customer, Hotel Manager, and Admin portals.

## 3. Live Endpoints & Architecture
- **Web App UI:** `/`
- **REST API Base:** `/api/v1`
- **Interactive Swagger Docs:** `/api/docs`
- **Health & DB Readiness:** `/api/v1/health`
