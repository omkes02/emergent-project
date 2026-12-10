import { describe, expect, it } from 'vitest';
import { evaluateRoomTypeAvailability } from '../../src/modules/availability/availability.helper.js';
import { parseIsoDateOnly } from '../../src/utils/dates.js';

describe('evaluateRoomTypeAvailability', () => {
  const baseRoomType = {
    id: 'rt-1',
    totalRooms: 5,
    basePrice: '100.00',
    maxGuests: 2,
    isActive: true
  };

  it('calculates availability across unseeded and overridden nights accurately', () => {
    const nights = [parseIsoDateOnly('2099-12-10'), parseIsoDateOnly('2099-12-11')];
    const inv = new Map([
      ['2099-12-11', { totalRooms: 5, reservedRooms: 4, isClosed: false, priceOverride: '150.00' }]
    ]);

    const res = evaluateRoomTypeAvailability({
      roomType: baseRoomType,
      nightDates: nights,
      inventoryByDate: inv,
      requestedRooms: 1,
      requestedGuests: 2
    });

    expect(res.available).toBe(true);
    expect(res.minAvailableRooms).toBe(1);
    expect(res.totalAmount).toBe('250.00');
  });

  it('marks range unavailable if any single night is closed or lacks inventory', () => {
    const nights = [parseIsoDateOnly('2099-12-10'), parseIsoDateOnly('2099-12-11')];
    const inv = new Map([
      ['2099-12-10', { totalRooms: 5, reservedRooms: 0, isClosed: true, priceOverride: null }]
    ]);

    const res = evaluateRoomTypeAvailability({
      roomType: baseRoomType,
      nightDates: nights,
      inventoryByDate: inv,
      requestedRooms: 1,
      requestedGuests: 1
    });

    expect(res.available).toBe(false);
    expect(res.minAvailableRooms).toBe(0);
  });

  it('enforces guest capacity across requested rooms', () => {
    const nights = [parseIsoDateOnly('2099-12-10')];
    const res = evaluateRoomTypeAvailability({
      roomType: baseRoomType,
      nightDates: nights,
      inventoryByDate: new Map(),
      requestedRooms: 1,
      requestedGuests: 3
    });

    expect(res.capacityOk).toBe(false);
    expect(res.available).toBe(false);
  });
});
