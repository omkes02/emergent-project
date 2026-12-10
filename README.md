# StayEase — Hotel Booking & Management Backend API

Production-oriented REST API for **StayEase**, built with **Node.js (ESM)**, **Express.js**, **PostgreSQL**, **Prisma ORM**, **Zod**, **JWT + Argon2id**, **Pino**, **Vitest + Supertest**, and **Swagger/OpenAPI**.

---

## Documentation Blueprint
- [Software Requirements Specification (SRS)](./docs/SRS.md)
- [System Architecture & Decision Log](./docs/architecture.md)
- [Database Design & ER Diagram](./docs/database-design.md)
- [Availability & Booking Concurrency Workflow](./docs/booking-workflow.md)
- [REST API Specification (`/api/v1`)](./docs/api-specification.md)
- [Security Architecture & Threat Model](./docs/security.md)
- [Technical Deep-Dive & Interview Prep](./docs/interview-prep.md)

---

## Local Setup Instructions

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in your PostgreSQL connection string (`DATABASE_URL` / `DIRECT_URL`) and a strong 32+ character `JWT_ACCESS_SECRET`.

3. **Run database migrations, constraints, and seed data**
   ```bash
   npx prisma generate
   npx prisma migrate dev --name init
   npm run db:constraints
   npm run prisma:seed
   ```

4. **Start development server**
   ```bash
   npm run dev
   ```
   - Health check: `GET http://localhost:4000/api/v1/health`
   - Swagger UI: `GET http://localhost:4000/api/docs`

---

## Running Tests

- **Unit tests** (no database required):
  ```bash
  npm run test:unit
  ```
- **Full suite (including PostgreSQL integration & 10-way booking concurrency test)**:
  Ensure `TEST_DATABASE_URL` (or `DATABASE_URL`) points to a test database with migrations + constraints applied, then run:
  ```bash
  npm test
  ```

---

## Production Deployment (Render + Neon PostgreSQL)

1. **Provision Neon PostgreSQL:**
   - Create a project on Neon and copy both the pooled (`-pooler`) `DATABASE_URL` and direct `DIRECT_URL` (`?sslmode=require`).
2. **Deploy Web Service on Render:**
   - Connect your GitHub repository; Render reads [`render.yaml`](./render.yaml) automatically.
   - Set `DATABASE_URL`, `DIRECT_URL`, and `CORS_ALLOWED_ORIGINS` (your React frontend origin) in Render Environment Settings.
   - Render runs `npm ci && npx prisma generate` during build and `npm run start:prod` (`prisma migrate deploy && node scripts/applyConstraints.js && node src/server.js`) on startup.
   - Health check path `/api/v1/health` verifies live PostgreSQL connectivity.
