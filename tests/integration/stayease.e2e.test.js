import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';

// Integration tests require TEST_DATABASE_URL (or DATABASE_URL) pointing to a test PostgreSQL DB.
const testDbUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const runIntegration = Boolean(testDbUrl);

describe.skipIf(!runIntegration)('StayEase End-to-End Integration & Concurrency Suite', () => {
  let app;
  let prisma;
  let expirePendingHoldsOnce;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = testDbUrl;
    process.env.JWT_ACCESS_SECRET =
      process.env.JWT_ACCESS_SECRET || 'integration_test_secret_key_at_least_32_chars';

    const { createApp } = await import('../../src/app.js');
    ({ prisma } = await import('../../src/config/db.js'));
    ({ expirePendingHoldsOnce } = await import('../../src/jobs/holdExpirationJob.js'));
    app = createApp();
  });

  beforeEach(async () => {
    await prisma.notification.deleteMany();
    await prisma.review.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.bookingItem.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.dailyRoomInventory.deleteMany();
    await prisma.roomType.deleteMany();
    await prisma.hotelAmenity.deleteMany();
    await prisma.hotel.deleteMany();
    await prisma.amenity.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
  });

  async function seedActorsAndHotel({ totalRooms = 2 } = {}) {
    const hash = await argon2.hash('StrongPass!123', { type: argon2.argon2id });
    const admin = await prisma.user.create({
      data: { email: 'admin@test.com', passwordHash: hash, fullName: 'Admin', role: 'ADMIN' }
    });
    const manager = await prisma.user.create({
      data: { email: 'manager@test.com', passwordHash: hash, fullName: 'Manager', role: 'HOTEL_MANAGER' }
    });
    const otherManager = await prisma.user.create({
      data: { email: 'manager2@test.com', passwordHash: hash, fullName: 'Other Manager', role: 'HOTEL_MANAGER' }
    });

    const wifi = await prisma.amenity.create({ data: { name: 'WiFi', slug: 'wifi' } });

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@test.com', password: 'StrongPass!123' });
    const managerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'manager@test.com', password: 'StrongPass!123' });
    const otherManagerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'manager2@test.com', password: 'StrongPass!123' });

    const custReg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'cust@test.com', password: 'StrongPass!123', fullName: 'Customer One' });

    const cust2Reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'cust2@test.com', password: 'StrongPass!123', fullName: 'Customer Two' });

    const hotelRes = await request(app)
      .post('/api/v1/hotels')
      .set('Authorization', `Bearer ${managerLogin.body.data.accessToken}`)
      .send({
        name: 'Ocean Breeze Hotel',
        description: 'Luxury beachfront stay with full amenities.',
        addressLine: '1 Beach Road',
        city: 'Goa',
        country: 'India',
        starRating: 5,
        amenityIds: [wifi.id]
      });

    expect(hotelRes.status).toBe(201);
    expect(hotelRes.body.data.status).toBe('PENDING_APPROVAL');

    // Approve hotel as Admin
    const approveRes = await request(app)
      .patch(`/api/v1/admin/hotels/${hotelRes.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken}`)
      .send({ status: 'ACTIVE' });
    expect(approveRes.status).toBe(200);

    // Add room type
    const roomRes = await request(app)
      .post(`/api/v1/hotels/${hotelRes.body.data.id}/rooms`)
      .set('Authorization', `Bearer ${managerLogin.body.data.accessToken}`)
      .send({
        name: 'Deluxe King',
        description: 'King bed with sea view',
        maxGuests: 2,
        totalRooms,
        basePrice: 120
      });
    expect(roomRes.status).toBe(201);

    return {
      adminToken: adminLogin.body.data.accessToken,
      managerToken: managerLogin.body.data.accessToken,
      otherManagerToken: otherManagerLogin.body.data.accessToken,
      customerToken: custReg.body.data.accessToken,
      customer2Token: cust2Reg.body.data.accessToken,
      hotel: hotelRes.body.data,
      roomType: roomRes.body.data
    };
  }

  it('enforces refresh token rotation and revokes token family on replay theft', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'rot@test.com', password: 'StrongPass!123', fullName: 'Rotation User' });
    expect(reg.status).toBe(201);

    const cookie1 = reg.headers['set-cookie'];
    const refresh1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    expect(refresh1.status).toBe(200);
    const cookie2 = refresh1.headers['set-cookie'];

    // Replay stale cookie1 -> 401 TOKEN_REUSE_DETECTED and revokes family
    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie1);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Even cookie2 is now revoked
    const afterTheft = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie2);
    expect(afterTheft.status).toBe(401);
  });

  it('prevents double booking under 10 concurrent requests for 1 remaining room', async () => {
    const { customerToken, hotel, roomType } = await seedActorsAndHotel({ totalRooms: 1 });

    const requests = Array.from({ length: 10 }, (_, idx) =>
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .set('Idempotency-Key', `race-key-${idx}`)
        .send({
          hotelId: hotel.id,
          roomTypeId: roomType.id,
          checkIn: '2099-12-10',
          checkOut: '2099-12-12',
          quantity: 1,
          guestsCount: 2
        })
    );

    const responses = await Promise.all(requests);
    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const inv = await prisma.dailyRoomInventory.findMany({ where: { roomTypeId: roomType.id } });
    expect(inv).toHaveLength(2);
    for (const night of inv) {
      expect(night.reservedRooms).toBe(1);
      expect(night.reservedRooms).toBeLessThanOrEqual(night.totalRooms);
    }
  });

  it('completes full booking -> simulated payment fail -> retry success -> cancel & refund -> inventory restored', async () => {
    const { customerToken, customer2Token, otherManagerToken, hotel, roomType } =
      await seedActorsAndHotel({ totalRooms: 2 });

    // Idempotent booking creation
    const payload = {
      hotelId: hotel.id,
      roomTypeId: roomType.id,
      checkIn: '2099-12-15',
      checkOut: '2099-12-17',
      quantity: 2,
      guestsCount: 4
    };
    const b1 = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'idem-1')
      .send(payload);
    expect(b1.status).toBe(201);
    expect(b1.body.data.totalAmount).toBe('480.00');

    const b1Replay = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'idem-1')
      .send(payload);
    expect(b1Replay.status).toBe(200);
    expect(b1Replay.body.data.id).toBe(b1.body.data.id);

    // IDOR check: customer2 cannot view customer1 booking, otherManager cannot edit hotel
    const idorRead = await request(app)
      .get(`/api/v1/bookings/${b1.body.data.id}`)
      .set('Authorization', `Bearer ${customer2Token}`);
    expect(idorRead.status).toBe(403);

    const idorHotelEdit = await request(app)
      .patch(`/api/v1/hotels/${hotel.id}`)
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .send({ name: 'Hijacked Name' });
    expect(idorHotelEdit.status).toBe(403);

    // Payment failure keeps booking PENDING_PAYMENT
    const p1 = await request(app)
      .post('/api/v1/payments/initiate')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'pay-1')
      .send({ bookingId: b1.body.data.id, method: 'SIMULATED_CARD' });
    expect(p1.status).toBe(201);

    const failVerify = await request(app)
      .post(`/api/v1/payments/${p1.body.data.id}/verify`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'FAILED', failureReason: 'Insufficient funds' });
    expect(failVerify.status).toBe(402);

    // Retry with new payment -> SUCCESS confirms booking
    const p2 = await request(app)
      .post('/api/v1/payments/initiate')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'pay-2')
      .send({ bookingId: b1.body.data.id, method: 'SIMULATED_UPI' });
    expect(p2.status).toBe(201);

    const okVerify = await request(app)
      .post(`/api/v1/payments/${p2.body.data.id}/verify`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ outcome: 'SUCCESS' });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.booking.status).toBe('CONFIRMED');

    // Cancel booking -> refunds & restores inventory to 0
    const cancelRes = await request(app)
      .post(`/api/v1/bookings/${b1.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Trip postponed' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.booking.status).toBe('CANCELLED');
    expect(cancelRes.body.data.refund.status).toBe('REFUNDED');

    const avail = await request(app)
      .get('/api/v1/availability/check')
      .query({ roomTypeId: roomType.id, checkIn: '2099-12-15', checkOut: '2099-12-17', rooms: 2 });
    expect(avail.status).toBe(200);
    expect(avail.body.data.available).toBe(true);
    expect(avail.body.data.minAvailableRooms).toBe(2);
  });

  it('expires stale PENDING_PAYMENT holds and restores inventory via sweeper', async () => {
    const { customerToken, hotel, roomType } = await seedActorsAndHotel({ totalRooms: 1 });

    const booking = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        hotelId: hotel.id,
        roomTypeId: roomType.id,
        checkIn: '2099-12-20',
        checkOut: '2099-12-21',
        quantity: 1,
        guestsCount: 1
      });
    expect(booking.status).toBe(201);

    // Force hold expiration in DB
    await prisma.booking.update({
      where: { id: booking.body.data.id },
      data: { expiresAt: new Date(Date.now() - 60_000) }
    });

    const expiredCount = await expirePendingHoldsOnce();
    expect(expiredCount).toBe(1);

    const updated = await prisma.booking.findUnique({ where: { id: booking.body.data.id } });
    expect(updated.status).toBe('EXPIRED');

    const avail = await request(app)
      .get('/api/v1/availability/check')
      .query({ roomTypeId: roomType.id, checkIn: '2099-12-20', checkOut: '2099-12-21', rooms: 1 });
    expect(avail.body.data.available).toBe(true);
  });
});
