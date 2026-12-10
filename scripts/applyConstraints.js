import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const STATEMENTS = [
  `DO $$ BEGIN
    ALTER TABLE daily_room_inventory
      ADD CONSTRAINT chk_inventory_no_oversell
      CHECK (reserved_rooms >= 0 AND reserved_rooms <= total_rooms);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END $$;`,

  `DO $$ BEGIN
    ALTER TABLE hotels
      ADD CONSTRAINT chk_hotels_star_rating
      CHECK (star_rating BETWEEN 1 AND 5);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END $$;`,

  `DO $$ BEGIN
    ALTER TABLE reviews
      ADD CONSTRAINT chk_reviews_rating
      CHECK (rating BETWEEN 1 AND 5);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END $$;`,

  `DO $$ BEGIN
    ALTER TABLE bookings
      ADD CONSTRAINT chk_bookings_dates
      CHECK (check_out > check_in AND nights >= 1);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END $$;`,

  `CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_user_idempotency
    ON bookings(user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;`,

  `CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_success_per_booking
    ON payments(booking_id)
    WHERE status IN ('SUCCESS', 'REFUNDED');`
];

async function main() {
  for (const sql of STATEMENTS) {
    await prisma.$executeRawUnsafe(sql);
  }
  console.log('PostgreSQL CHECK constraints and partial unique indexes verified.');
}

main()
  .catch((err) => {
    console.error('Failed to apply PostgreSQL constraints:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
