/**
 * Mindestalter für ein Konto: 14 Jahre (Österreich, eigene Einwilligung in
 * Dienste der Informationsgesellschaft, § 4 Abs. 4 DSG). Entscheidung des
 * Betreibers vom 30.11.2026: das Geburtsdatum dient NUR dieser Prüfung.
 * Dieselbe Grenze setzt der Trigger `profiles_mindestalter` in der Datenbank
 * (Migration 20261130210000), die Formulare prüfen vorher, damit der Nutzer
 * eine verständliche Meldung bekommt.
 */
import { viennaToday } from './event-time';

export const MIN_AGE_YEARS = 14;

/** Spätestes Geburtsdatum (YYYY-MM-DD), mit dem man heute mindestens 14 ist. */
export function latestBirthDateForMinAge(today: string = viennaToday()): string {
  const [y, m, d] = today.split('-').map(Number);
  // 29. Februar: wer am 29.02. geboren ist, wird in Nicht-Schaltjahren am 28.02. älter.
  const lastDay = new Date(Date.UTC(y - MIN_AGE_YEARS, m, 0)).getUTCDate();
  return `${y - MIN_AGE_YEARS}-${String(m).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

/** Ist die Person mit diesem Geburtsdatum (YYYY-MM-DD) heute mindestens 14? */
export function isOldEnough(birthDate: string, today: string = viennaToday()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  return birthDate <= latestBirthDateForMinAge(today);
}
