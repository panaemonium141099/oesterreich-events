import { describe, expect, it } from 'vitest';
import { DEFAULT_NEAR_CONFIG } from '@/lib/app-api/near';
import { emptySignals, friendsLabel, nearLabel, planFeed, type FeedInput, type FeedSignals } from '@/lib/app-api/feed';
import { EISENSTADT, north, payloadOf, sid, type FixturePoint } from './near-fixture';

const TODAY = '2026-11-05'; // Donnerstag, Wochenende 6. bis 8.
const CATS = ['Musik', 'Kultur & Bühne', 'Märkte & Feste', 'Sport & Bewegung'];

function events(start: number, count: number, day: string, km: number, over: Partial<FixturePoint> = {}): FixturePoint[] {
  return Array.from({ length: count }, (_, i) => ({
    id: sid(start + i),
    ...north(EISENSTADT, km + i * 0.5),
    category: CATS[i % CATS.length],
    day,
    score: 60 - i,
    ...over,
  }));
}

const points: FixturePoint[] = [
  ...events(100, 10, '2026-11-05', 2),
  ...events(200, 10, '2026-11-07', 3),
  ...events(300, 10, '2026-11-10', 4),
  // Tirol: weit weg, zählt nur, wenn erweitert wird.
  ...events(900, 10, '2026-11-05', 300, { bundesland: 'tirol' }),
];
const payload = payloadOf(points);

const base: FeedInput = {
  payload,
  today: TODAY,
  position: EISENSTADT,
  radiusKm: 15,
  homeBundesland: 'burgenland',
  config: DEFAULT_NEAR_CONFIG,
  signals: null,
  categoryLabel: c => c,
};

const ids = (feed: ReturnType<typeof planFeed>, id: string) =>
  feed.find(s => s.id === id)?.items.map(it => payload.ids[it.index]) ?? [];

describe('planFeed ohne Anmeldung', () => {
  const feed = planFeed(base);

  it('Heute, Wochenende, Beliebt; ohne „Für dich"', () => {
    expect(feed.map(s => s.id)).toEqual(['near-today', 'near-weekend', 'popular']);
    expect(feed.map(s => s.title)).toEqual(['Heute in deiner Nähe', 'Am Wochenende in deiner Nähe', 'Beliebt in deiner Nähe']);
  });

  it('jeder Abschnitt im verlangten Umkreis, Tirol bleibt draußen', () => {
    for (const s of feed) expect(s.scope).toMatchObject({ usedKm: 15, widened: false });
    expect(feed.flatMap(s => s.items).every(it => it.distanceKm! < 15)).toBe(true);
  });

  it('kein Event zweimal', () => {
    const all = feed.flatMap(s => s.items.map(it => it.index));
    expect(new Set(all).size).toBe(all.length);
  });

  it('Begründung: Entfernung, in Beliebt die Beliebtheit', () => {
    expect(feed[0].items[0].reason).toEqual({ kind: 'near', label: '2 km entfernt' });
    expect(feed[2].items[0].reason).toEqual({ kind: 'popular', label: 'Beliebt in deiner Nähe' });
  });

  it('nie mehr als zwei derselben Kategorie hintereinander', () => {
    for (const s of feed) {
      const cats = s.items.map(it => payload.cats[payload.cat[it.index]]);
      for (let i = 2; i < cats.length; i++) expect(cats[i] === cats[i - 1] && cats[i] === cats[i - 2]).toBe(false);
    }
  });
});

describe('planFeed erweitert, wenn in der Nähe zu wenig ist', () => {
  it('heute nur zwei Events in der Nähe: Umfang wird größer', () => {
    const sparse = payloadOf([...events(100, 2, '2026-11-05', 2), ...events(500, 10, '2026-11-05', 45)]);
    const feed = planFeed({ ...base, payload: sparse });
    expect(feed[0].scope).toMatchObject({ usedKm: 60, widened: true, label: 'im Umkreis von 60 km' });
  });
});

describe('planFeed ohne Position', () => {
  it('ganz Österreich, nach Beliebtheit', () => {
    const feed = planFeed({ ...base, position: null, homeBundesland: null });
    expect(feed[0].title).toBe('Heute');
    expect(feed[0].scope).toMatchObject({ level: 'country', usedKm: null, label: 'in ganz Österreich' });
    expect(feed[0].items[0].reason.kind).toBe('popular');
    expect(feed.find(s => s.id === 'popular')!.title).toBe('Beliebt in Österreich');
  });
});

describe('planFeed mit Signalen', () => {
  const signals = (over: Partial<FeedSignals>): FeedSignals => ({ ...emptySignals(), ...over });

  it('„Für dich" mit gefolgtem Künstler, Freunden und Interesse; Gemerktes fehlt dort', () => {
    const feed = planFeed({
      ...base,
      signals: signals({
        followed: new Map([[sid(305), 'Bilderbuch']]),
        friends: new Map([[sid(201), 2]]),
        interests: new Set(['Sport & Bewegung']),
        savedIds: new Set([sid(303)]),
      }),
    });
    expect(feed[0].id).toBe('for-you');
    const forYou = feed[0].items.map(it => ({ id: payload.ids[it.index], reason: it.reason }));
    expect(forYou[0]).toEqual({ id: sid(305), reason: { kind: 'followed_artist', label: 'Du folgst Bilderbuch' } });
    expect(forYou[1]).toEqual({ id: sid(201), reason: { kind: 'friends', label: friendsLabel(2), count: 2 } });
    expect(forYou.slice(2).every(x => x.reason.kind === 'interest')).toBe(true);
    expect(forYou.some(x => x.id === sid(303))).toBe(false);
  });

  it('„Weniger davon" blendet das Event überall aus', () => {
    const feed = planFeed({ ...base, signals: signals({ lessIds: new Set([sid(100)]) }) });
    expect(feed.flatMap(s => s.items.map(it => payload.ids[it.index]))).not.toContain(sid(100));
    expect(ids(feed, 'near-today')[0]).toBe(sid(101));
  });

  it('„Weniger davon" für eine Kategorie schiebt sie nach hinten', () => {
    const feed = planFeed({ ...base, signals: signals({ lessCategories: new Map([['Musik', 2]]) }) });
    const today = ids(feed, 'near-today');
    expect(payload.cats[payload.cat[payload.ids.indexOf(today[0])]]).not.toBe('Musik');
  });

  it('ohne passende Signale kein „Für dich"', () => {
    const feed = planFeed({ ...base, signals: signals({ interests: new Set(['Wellness & Spiritualität']) }) });
    expect(feed.map(s => s.id)).not.toContain('for-you');
  });
});

describe('planFeed bei vollem Bestand', () => {
  it('ohne Position über 90.000 Punkte in unter einer Sekunde', () => {
    const many = payloadOf(
      Array.from({ length: 90_000 }, (_, i) => ({
        id: sid(i + 1),
        lat: 47 + (i % 200) / 100,
        lng: 10 + (i % 700) / 100,
        category: CATS[i % CATS.length],
        day: i % 3 === 0 ? '2026-11-05' : '2026-11-07',
        score: i % 76,
      })),
    );
    const t = performance.now();
    const feed = planFeed({ ...base, payload: many, position: null, homeBundesland: null });
    expect(performance.now() - t).toBeLessThan(1000);
    expect(feed.every(s => s.items.length === 12)).toBe(true);
  });
});

describe('Texte', () => {
  it('Entfernung mit „ca." bei Gemeinde-Mittelpunkten', () => {
    expect(nearLabel(4.24, 'exact')).toBe('4,2 km entfernt');
    expect(nearLabel(12.4, 'municipality')).toBe('ca. 12 km entfernt');
    expect(nearLabel(0.3, 'municipality')).toBe('unter 1 km entfernt');
    expect(friendsLabel(1)).toBe('1 Freund oder Freundin ist dabei');
    expect(friendsLabel(3)).toBe('3 aus deinem Freundeskreis sind dabei');
  });
});
