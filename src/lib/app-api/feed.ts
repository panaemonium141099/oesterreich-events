/**
 * Startseite der App mit Ort und Person (`GET /api/app/v1/feed`).
 *
 * Der Server entscheidet Auswahl, Reihenfolge und Umfang der Abschnitte;
 * die App zeigt sie der Reihe nach. Abschnitte:
 *
 *   for-you       Für dich (nur angemeldet, mit Signalen)
 *   near-today    Heute in deiner Nähe
 *   near-weekend  Am Wochenende in deiner Nähe
 *   popular       Beliebt in deiner Nähe (nächste 14 Tage)
 *
 * Jeder Abschnitt wählt seinen Umfang selbst (`widenScope`: Umkreis, dann
 * größere Stufen, Bundesland, ganzes Land), damit „heute" auch im
 * Waldviertel etwas zeigt. Kein Event erscheint zweimal; nicht mehr als
 * zwei Events derselben Kategorie hintereinander.
 *
 * „Für dich" ist regelbasiert: gefolgte Künstler, Freunde (Zusage in einer
 * gemeinsamen Gruppe zum Event), Interessen aus den Einstellungen,
 * Kategorien gemerkter Events und „Mehr davon"; „Weniger davon" blendet
 * das Event aus und wertet die Kategorie überall ab. Ein lernendes Modell
 * lohnt erst mit genug Signalen.
 *
 * Pur: keine Datenbank, keine Uhr (`today` kommt herein).
 */
import type { MapPointsPayload } from '@/lib/v4/map-points';
import { weekendWindow } from '@/lib/v4/landing-picks';
import { addViennaDays } from '@/lib/utils/event-time';
import { getSite } from '@/lib/site';
import {
  countryScope,
  diversify,
  distancesFrom,
  filterPoints,
  pointPrecision,
  widenScope,
  type NearConfig,
  type NearFilter,
  type NearScope,
} from './near';

export const APP_FEED_VERSION = 1;
export const FEED_SECTION_SIZE = 12;
/** „Für dich" erscheint erst ab so vielen passenden Events. */
export const FOR_YOU_MIN = 3;
/** Horizont von „Für dich" und „Beliebt" in Tagen (heute eingeschlossen). */
export const FEED_HORIZON_DAYS = 14;

export type ReasonKind = 'near' | 'followed_artist' | 'friends' | 'similar_to_saved' | 'interest' | 'popular';

export interface FeedReason {
  kind: ReasonKind;
  /** Zeile unter dem Event: „Du folgst Bilderbuch", „4 km entfernt". */
  label: string;
  /** Bei `friends`: wie viele. */
  count?: number;
}

export interface FeedSignals {
  /** Kategorien aus den Einstellungen. */
  interests: Set<string>;
  /** Kurz-IDs gemerkter Events (erscheinen nicht in „Für dich"). */
  savedIds: Set<string>;
  /** Kategorie → Zahl gemerkter Events und Titel des jüngsten. */
  savedByCategory: Map<string, { count: number; title: string }>;
  /** Kurz-IDs mit „Weniger davon" (erscheinen nirgends). */
  lessIds: Set<string>;
  lessCategories: Map<string, number>;
  moreCategories: Map<string, number>;
  /** Kurz-ID → Name des gefolgten Künstlers. */
  followed: Map<string, string>;
  /** Kurz-ID → Zahl der Freunde, die in einer Gruppe zugesagt haben. */
  friends: Map<string, number>;
}

export function emptySignals(): FeedSignals {
  return {
    interests: new Set(),
    savedIds: new Set(),
    savedByCategory: new Map(),
    lessIds: new Set(),
    lessCategories: new Map(),
    moreCategories: new Map(),
    followed: new Map(),
    friends: new Map(),
  };
}

export function hasPersonalSignals(s: FeedSignals): boolean {
  return (
    s.interests.size > 0 ||
    s.savedByCategory.size > 0 ||
    s.moreCategories.size > 0 ||
    s.followed.size > 0 ||
    s.friends.size > 0
  );
}

export interface FeedInput {
  payload: MapPointsPayload;
  /** Wiener Kalendertag (YYYY-MM-DD). */
  today: string;
  position: { lat: number; lng: number } | null;
  radiusKm: number;
  homeBundesland: string | null;
  config: NearConfig;
  /** null: nicht angemeldet oder Personalisierung aus. */
  signals: FeedSignals | null;
  /** Anzeigename einer Kategorie („Märkte & Feste"). */
  categoryLabel: (category: string) => string;
}

export interface PlannedItem {
  index: number;
  distanceKm: number | null;
  reason: FeedReason;
}

export interface PlannedSection {
  id: 'for-you' | 'near-today' | 'near-weekend' | 'popular';
  title: string;
  scope: NearScope;
  items: PlannedItem[];
}

// ── Begründungen ────────────────────────────────────────────────────────

function kmText(km: number): string {
  if (km < 1) return 'unter 1';
  return km < 10 ? km.toFixed(1).replace('.', ',').replace(',0', '') : String(Math.round(km));
}

export function nearLabel(km: number, precision: 'exact' | 'municipality'): string {
  return precision === 'municipality' && km >= 1 ? `ca. ${kmText(km)} km entfernt` : `${kmText(km)} km entfernt`;
}

function shortTitle(title: string): string {
  const t = title.trim();
  return t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t;
}

export function friendsLabel(n: number): string {
  return n === 1 ? '1 Freund oder Freundin ist dabei' : `${n} aus deinem Freundeskreis sind dabei`;
}

// ── Gewichte ────────────────────────────────────────────────────────────

/** Beitrag je Signal zu „Für dich" (Score 0 bis 75 zählt als 0 bis 0,75). */
const W = {
  followed: 3,
  friendEach: 1.2,
  friendMax: 3,
  interest: 1,
  savedEach: 0.4,
  savedMax: 5,
  moreEach: 0.6,
  moreMax: 3,
  lessEach: 0.8,
  lessMax: 4,
  /** Abzug am Rand des Umfangs. */
  distance: 0.5,
} as const;

/** „Weniger davon" in den übrigen Abschnitten: Score-Punkte je Feedback. */
const LESS_PENALTY_POINTS = 15;
/** Entfernung in den Nähe-Abschnitten: Score-Punkte am Rand des Umfangs. */
const NEAR_DISTANCE_POINTS = 30;
const POPULAR_DISTANCE_POINTS = 10;
/** So viele Kandidaten je gezeigtem Platz bekommt die Vielfalt zur Auswahl. */
const DIVERSITY_POOL_FACTOR = 4;

interface Personal {
  value: number;
  reason: FeedReason | null;
}

function personal(
  p: MapPointsPayload,
  i: number,
  s: FeedSignals,
  categoryLabel: (c: string) => string,
): Personal {
  const id = p.ids[i];
  const cat = p.cats[p.cat[i]] || null;
  const parts: Array<{ value: number; reason: FeedReason }> = [];

  const artist = s.followed.get(id);
  if (artist) parts.push({ value: W.followed, reason: { kind: 'followed_artist', label: `Du folgst ${artist}` } });
  const friends = s.friends.get(id) ?? 0;
  if (friends > 0) {
    parts.push({
      value: W.friendEach * Math.min(friends, W.friendMax),
      reason: { kind: 'friends', label: friendsLabel(friends), count: friends },
    });
  }
  if (cat && s.interests.has(cat)) {
    parts.push({ value: W.interest, reason: { kind: 'interest', label: `Weil dich ${categoryLabel(cat)} interessiert` } });
  }
  const saved = cat ? s.savedByCategory.get(cat) : undefined;
  if (saved) {
    parts.push({
      value: W.savedEach * Math.min(saved.count, W.savedMax),
      reason: { kind: 'similar_to_saved', label: `Ähnlich wie „${shortTitle(saved.title)}“` },
    });
  }
  const more = cat ? s.moreCategories.get(cat) ?? 0 : 0;
  if (more > 0) {
    parts.push({
      value: W.moreEach * Math.min(more, W.moreMax),
      reason: { kind: 'interest', label: `Mehr ${categoryLabel(cat!)}, wie gewünscht` },
    });
  }
  const less = cat ? s.lessCategories.get(cat) ?? 0 : 0;

  const best = parts.reduce<{ value: number; reason: FeedReason } | null>((a, b) => (!a || b.value > a.value ? b : a), null);
  const value = parts.reduce((sum, x) => sum + x.value, 0) - W.lessEach * Math.min(less, W.lessMax);
  return { value, reason: best?.reason ?? null };
}

// ── Planung ─────────────────────────────────────────────────────────────

export function planFeed(input: FeedInput): PlannedSection[] {
  const { payload: p, today, position, signals, config } = input;
  const dist = position ? distancesFrom(p, position.lat, position.lng) : null;
  const horizonEnd = addViennaDays(today, FEED_HORIZON_DAYS - 1);
  const weekend = weekendWindow(today);
  const exclude = signals?.lessIds ?? null;
  const used = new Set<number>();

  const scoped = (filter: NearFilter) => {
    const candidates = filterPoints(p, { ...filter, excludeIds: exclude });
    if (!position || !dist) return { scope: countryScope(), indices: candidates };
    return widenScope(p, candidates, dist, {
      config,
      requestedKm: input.radiusKm,
      homeBundesland: input.homeBundesland,
    });
  };
  /** Entfernung relativ zum Umfang (0 in der Mitte, 1 am Rand). */
  const relDist = (i: number, scope: NearScope) => {
    if (!dist) return 0;
    const scale = scope.usedKm ?? Math.max(config.stepsKm[config.stepsKm.length - 1], input.radiusKm);
    return Math.min(dist[i] / scale, 2);
  };
  const lessPenalty = (i: number) => {
    const cat = p.cats[p.cat[i]];
    return signals && cat ? LESS_PENALTY_POINTS * Math.min(signals.lessCategories.get(cat) ?? 0, W.lessMax) : 0;
  };
  const distanceKm = (i: number) => (dist ? Math.max(0.1, Math.round(dist[i] * 10) / 10) : null);
  const baseReason = (i: number, popular: boolean): FeedReason => {
    if (signals) {
      const strong = personal(p, i, signals, input.categoryLabel).reason;
      if (strong && (strong.kind === 'followed_artist' || strong.kind === 'friends')) return strong;
    }
    if (dist && !popular) return { kind: 'near', label: nearLabel(distanceKm(i)!, pointPrecision(p, i)) };
    return { kind: 'popular', label: position ? 'Beliebt in deiner Nähe' : 'Gerade beliebt' };
  };
  /**
   * Die ersten Events der Rangfolge, die noch in keinem Abschnitt stehen,
   * mit Vielfalt. Nur der Kopf der Liste geht in `diversify` (ohne Position
   * sind es sonst rund 90.000 Kandidaten); Begründungen nur für die Gezeigten.
   */
  const take = (order: number[], reasonOf: (i: number) => FeedReason): PlannedItem[] => {
    const head: number[] = [];
    for (const i of order) {
      if (used.has(i)) continue;
      head.push(i);
      if (head.length >= FEED_SECTION_SIZE * DIVERSITY_POOL_FACTOR) break;
    }
    const picked = diversify(head, i => p.cats[p.cat[i]] || null, 2, FEED_SECTION_SIZE);
    for (const i of picked) used.add(i);
    return picked.map(i => ({ index: i, distanceKm: distanceKm(i), reason: reasonOf(i) }));
  };
  const byRank = (indices: number[], rank: (i: number) => number) =>
    indices
      .map(i => ({ i, r: rank(i) }))
      .sort((a, b) => b.r - a.r || p.start[a.i] - p.start[b.i] || (p.ids[a.i] < p.ids[b.i] ? -1 : 1))
      .map(x => x.i);

  const sections: PlannedSection[] = [];
  const near = position ? ' in deiner Nähe' : '';

  // Für dich
  if (signals && hasPersonalSignals(signals)) {
    const { scope, indices } = scoped({ dateFrom: today, dateTo: horizonEnd });
    const ranked = indices
      .filter(i => !signals.savedIds.has(p.ids[i]))
      .map(i => ({ i, pers: personal(p, i, signals, input.categoryLabel) }))
      .filter(x => x.pers.value > 0 && x.pers.reason !== null)
      .map(x => ({ i: x.i, reason: x.pers.reason!, r: x.pers.value + p.score[x.i] / 100 - W.distance * relDist(x.i, scope) }))
      .sort((a, b) => b.r - a.r || p.start[a.i] - p.start[b.i] || (p.ids[a.i] < p.ids[b.i] ? -1 : 1));
    if (ranked.length >= FOR_YOU_MIN) {
      const reasons = new Map(ranked.map(x => [x.i, x.reason]));
      const items = take(ranked.map(x => x.i), i => reasons.get(i)!);
      if (items.length >= FOR_YOU_MIN) sections.push({ id: 'for-you', title: 'Für dich', scope, items });
      else for (const it of items) used.delete(it.index);
    }
  }

  // Heute
  {
    const { scope, indices } = scoped({ dateFrom: today, dateTo: today });
    const order = byRank(indices, i => p.score[i] - NEAR_DISTANCE_POINTS * relDist(i, scope) - lessPenalty(i));
    const items = take(order, i => baseReason(i, false));
    if (items.length > 0) sections.push({ id: 'near-today', title: `Heute${near}`, scope, items });
  }

  // Wochenende
  {
    const { scope, indices } = scoped({ dateFrom: weekend.from, dateTo: weekend.to });
    const order = byRank(indices, i => p.score[i] - NEAR_DISTANCE_POINTS * relDist(i, scope) - lessPenalty(i));
    const items = take(order, i => baseReason(i, false));
    if (items.length > 0) sections.push({ id: 'near-weekend', title: `Am Wochenende${near}`, scope, items });
  }

  // Beliebt
  {
    const { scope, indices } = scoped({ dateFrom: today, dateTo: horizonEnd });
    const order = byRank(indices, i => p.score[i] - POPULAR_DISTANCE_POINTS * relDist(i, scope) - lessPenalty(i));
    const items = take(order, i => baseReason(i, true));
    if (items.length > 0) {
      const title = position ? 'Beliebt in deiner Nähe' : `Beliebt in ${getSite().countryName.de}`;
      sections.push({ id: 'popular', title, scope, items });
    }
  }

  return sections;
}
