import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/utils/AppError.js';
import { formatIsoDateOnly, parseIsoDateOnly, validateStayDates } from '../../src/utils/dates.js';
import { centsToDecimalString, sumCents, toCents } from '../../src/utils/money.js';
import { buildPaginationMeta, parsePagination } from '../../src/utils/pagination.js';

describe('money utilities', () => {
  it('prevents IEEE-754 floating point drift', () => {
    const total = sumCents(['0.10', '0.20', 19.99]);
    expect(total).toBe(2029);
    expect(centsToDecimalString(total)).toBe('20.29');
  });

  it('converts numbers and strings accurately', () => {
    expect(toCents(185)).toBe(18500);
    expect(toCents('185.50')).toBe(18550);
  });
});

describe('date utilities', () => {
  it('validates half-open stay dates and generates exact night dates', () => {
    const result = validateStayDates('2099-12-10', '2099-12-13');
    expect(result.nights).toBe(3);
    expect(result.nightDates.map(formatIsoDateOnly)).toEqual([
      '2099-12-10',
      '2099-12-11',
      '2099-12-12'
    ]);
  });

  it('rejects impossible calendar dates like Feb 30', () => {
    expect(() => parseIsoDateOnly('2026-02-30')).toThrow(AppError);
  });

  it('rejects checkOut <= checkIn and stays > 30 nights', () => {
    expect(() => validateStayDates('2099-12-10', '2099-12-10')).toThrow(AppError);
    expect(() => validateStayDates('2099-12-01', '2100-01-05')).toThrow(AppError);
  });
});

describe('pagination utilities', () => {
  it('caps limit at maxLimit and computes skip & metadata', () => {
    const parsed = parsePagination({ page: '2', limit: '500' });
    expect(parsed).toEqual({ page: 2, limit: 50, skip: 50 });

    const meta = buildPaginationMeta({ page: 2, limit: 10, totalItems: 25 });
    expect(meta).toEqual({
      page: 2,
      limit: 10,
      totalItems: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true
    });
  });
});
