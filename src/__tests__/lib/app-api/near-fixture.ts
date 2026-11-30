/**
 * Kleiner Karten-Snapshot für die Umkreis-Tests (Format v2 wie
 * `get_event_map_points`). Tage als Wiener Kalendertage.
 */
import type { MapPointsPayload } from '@/lib/v4/map-points';
import { mapPointDayOffset } from '@/lib/v4/map-points';

export interface FixturePoint {
  id: string;
  lat: number;
  lng: number;
  category?: string;
  bundesland?: string;
  district?: string;
  tier?: string;
  day?: string;
  score?: number;
  /** bit0 boosted, bit1 student, bit2 family, bit3 gratis, bit4 ungefähr */
  flags?: number;
}

/** Eisenstadt (Mittelpunkt der Stammdatei). */
export const EISENSTADT = { lat: 47.84667, lng: 16.524897 };

/** Punkt in `km` Entfernung nördlich von `from` (1° Breite ≈ 111,19 km). */
export function north(from: { lat: number; lng: number }, km: number): { lat: number; lng: number } {
  return { lat: from.lat + km / 111.195, lng: from.lng };
}

export function payloadOf(points: FixturePoint[]): MapPointsPayload {
  const dict = (values: string[]) => [...new Set(values)].sort();
  const cats = dict(points.map(p => p.category ?? 'Musik'));
  const bls = dict(points.map(p => p.bundesland ?? 'burgenland'));
  const districts = dict(points.map(p => p.district ?? ''));
  const tiers = dict(points.map(p => p.tier ?? ''));
  return {
    v: 2,
    n: points.length,
    ids: points.map(p => p.id),
    lat: points.map(p => p.lat),
    lng: points.map(p => p.lng),
    cats,
    cat: points.map(p => cats.indexOf(p.category ?? 'Musik')),
    bls,
    bl: points.map(p => bls.indexOf(p.bundesland ?? 'burgenland')),
    districts,
    district: points.map(p => districts.indexOf(p.district ?? '')),
    tiers,
    tier: points.map(p => tiers.indexOf(p.tier ?? '')),
    start: points.map(p => mapPointDayOffset(p.day ?? '2026-11-05')),
    end: points.map(() => 0),
    score: points.map(p => p.score ?? 40),
    flags: points.map(p => p.flags ?? 0),
  };
}

/** Kurz-ID aus einer Zahl (12 Hex). */
export const sid = (n: number) => n.toString(16).padStart(12, '0');
