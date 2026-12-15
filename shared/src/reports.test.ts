import { describe, expect, it } from 'vitest';
import { reportPeriodQuerySchema } from './reports.js';

describe('reportPeriodQuerySchema', () => {
  it('accepts an empty query and a valid range', () => {
    expect(reportPeriodQuerySchema.safeParse({}).success).toBe(true);
    expect(
      reportPeriodQuerySchema.safeParse({ from: '2026-01-01', to: '2026-01-31' }).success,
    ).toBe(true);
    expect(reportPeriodQuerySchema.safeParse({ from: '2026-01-01' }).success).toBe(true);
  });

  it('rejects inverted ranges, impossible dates and ranges over 366 days', () => {
    expect(
      reportPeriodQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success,
    ).toBe(false);
    expect(reportPeriodQuerySchema.safeParse({ from: '2026-02-30' }).success).toBe(false);
    // 2026-01-01 → 2027-01-02 inclusive son 367 días.
    expect(
      reportPeriodQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-02' }).success,
    ).toBe(false);
    expect(
      reportPeriodQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-01' }).success,
    ).toBe(true);
  });
});
