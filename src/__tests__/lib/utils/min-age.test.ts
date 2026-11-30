import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIN_AGE_YEARS, isOldEnough, latestBirthDateForMinAge } from '@/lib/utils/min-age';

describe('Mindestalter 14', () => {
  it('am 14. Geburtstag alt genug, einen Tag davor nicht', () => {
    expect(isOldEnough('2012-11-05', '2026-11-05')).toBe(true);
    expect(isOldEnough('2012-11-06', '2026-11-05')).toBe(false);
    expect(isOldEnough('1990-01-01', '2026-11-05')).toBe(true);
  });

  it('29. Februar: in Nicht-Schaltjahren zählt der 28.', () => {
    expect(latestBirthDateForMinAge('2026-02-28')).toBe('2012-02-28');
    expect(latestBirthDateForMinAge('2028-02-29')).toBe('2014-02-28');
  });

  it('Unsinn ist nie alt genug', () => {
    expect(isOldEnough('', '2026-11-05')).toBe(false);
    expect(isOldEnough('05.11.2000', '2026-11-05')).toBe(false);
  });

  it('dieselbe Grenze steht im Datenbank-Trigger', () => {
    const sql = readFileSync('supabase/migrations/20261130210000_tracking_einwilligung_mindestalter.sql', 'utf8');
    expect(sql).toContain(`interval '${MIN_AGE_YEARS} years'`);
  });
});
