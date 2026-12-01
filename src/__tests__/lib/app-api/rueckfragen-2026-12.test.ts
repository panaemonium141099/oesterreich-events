/**
 * Rückfragen der App vom 01.12.2026 (Übergabe Abschnitt 11): Event über die
 * Adresse, Startort als Gemeinde-ID, Countdown ohne Platzhalter-Mitternacht,
 * Phase über Mitternacht, Zustimmung für /api/analytics, App-Links ohne /auth.
 */
import { describe, expect, it } from 'vitest';
import { eventPathSegments } from '@/lib/app-api/event-resolve';
import { arrivalPlace, normalizeArrivalFrom } from '@/lib/app-api/places';
import { APP_LINK_PATHS, appleAppSiteAssociation } from '@/lib/app-api/app-links';
import { buildCompanion } from '@/lib/app-api/companion';
import { analyticsConsent } from '@/lib/analytics/consent';
import { arrivalText, buildOebbScottyUrl } from '@/lib/plans/deep-links';
import { earliestPlanEvent, planCountdownTarget, planReminderSchedule } from '@/lib/push/rules';
import type { Event } from '@/types/events';
import type { PlanWithEvents } from '@/types/plans';

describe('eventPathSegments', () => {
  it('nimmt ganze Adressen, Pfade, Sprache, Abfrage und Anker', () => {
    const want = ['7533-ollersdorf-im-burgenland', '2026-12-06', 'adventmarkt'];
    expect(eventPathSegments('https://lasstreffen.at/events/7533-ollersdorf-im-burgenland/2026-12-06/adventmarkt')).toEqual(want);
    expect(eventPathSegments('/events/7533-ollersdorf-im-burgenland/2026-12-06/adventmarkt/')).toEqual(want);
    expect(eventPathSegments('https://www.lasstreffen.at/en/events/7533-ollersdorf-im-burgenland/2026-12-06/adventmarkt?utm_source=x#t')).toEqual(want);
  });

  it('ältere Formen und kodierte Umlaute', () => {
    expect(eventPathSegments('/events/1a2b3c4d-fest')).toEqual(['1a2b3c4d-fest']);
    expect(eventPathSegments('/events/8020-graz/m%C3%BChlfest-1a2b3c4d')).toEqual(['8020-graz', 'mühlfest-1a2b3c4d']);
  });

  it('lehnt alles andere ab', () => {
    const bad = [null, '', '/kuenstler/seiler-und-speer', '/events', '/events/', '/events/a//b', '/events/a%2Fb', '/events/a/b/c/d', '/xevents/a', 'x'.repeat(700)];
    for (const input of bad) expect(eventPathSegments(input)).toBeNull();
  });
});

describe('Startort als Gemeinde', () => {
  it('speichert die ID als eindeutiges label', () => {
    expect(normalizeArrivalFrom('g:20624')).toBe('Mühldorf · Kärnten');
    expect(normalizeArrivalFrom('g:31330')).toBe('Mühldorf · Niederösterreich');
    expect(normalizeArrivalFrom('  Wien Hbf ')).toBe('Wien Hbf');
    expect(normalizeArrivalFrom('')).toBeNull();
    expect(normalizeArrivalFrom(null)).toBeNull();
    expect(normalizeArrivalFrom('g:99999')).toBeUndefined();
  });

  it('findet aus ID und label genau diese Gemeinde, aus Freitext die erste', () => {
    expect(arrivalPlace('g:80239')?.id).toBe('g:80239');
    expect(arrivalPlace('Warth · Vorarlberg')?.id).toBe('g:80239');
    expect(arrivalPlace('Warth · Niederösterreich')?.id).toBe('g:31843');
    expect(arrivalPlace('Eisenstadt')?.kind).toBe('gemeinde');
    expect(arrivalPlace('  ')).toBeNull();
  });

  it('zeigt und sucht „Ort, Land“', () => {
    expect(arrivalText('Mühldorf · Kärnten')).toBe('Mühldorf, Kärnten');
    expect(arrivalText(null)).toBeNull();
    const target = { location_name: 'Orpheum', address: null, bundesland: 'steiermark', start_date: null } as unknown as Event;
    const url = new URL(buildOebbScottyUrl(target, 'Mühldorf · Kärnten', '2026-12-11'));
    expect(url.searchParams.get('S')).toBe('Mühldorf, Kärnten');
  });
});

describe('Countdown und frühestes Event', () => {
  const midnight = { title: 'Adventmarkt', start_date: '2026-12-10T23:00:00Z' }; // 00:00 Wien, Platzhalter
  const evening = { title: 'Konzert', start_date: '2026-12-11T19:00:00Z' }; // 20:00 Wien

  it('Platzhalter-Mitternacht ist kein Beginn', () => {
    expect(earliestPlanEvent([midnight, evening])).toBe(evening);
    expect(planCountdownTarget('2026-12-11', [midnight, evening]).toISOString()).toBe('2026-12-11T19:00:00.000Z');
    // nur Platzhalter: 19 Uhr Wiener Zeit
    expect(planCountdownTarget('2026-12-11', [midnight]).toISOString()).toBe('2026-12-11T18:00:00.000Z');
    expect(planCountdownTarget('2026-12-11', []).toISOString()).toBe('2026-12-11T18:00:00.000Z');
  });

  it('Erinnerung „3 Stunden“ hängt am Event mit Uhrzeit', () => {
    const p = { id: 'p', user_id: 'u', name: 'X', plan_date: '2026-12-11', reminder_7d: false, reminder_1d: false, reminder_3h: true };
    const e = earliestPlanEvent([midnight, evening])!;
    const [r] = planReminderSchedule({ ...p, first_start: e.start_date, first_title: e.title });
    expect(r.at.toISOString()).toBe('2026-12-11T16:00:00.000Z');
    expect(r.title).toBe('In 3 Stunden: Konzert');
  });
});

describe('Begleiter über Mitternacht', () => {
  const ev = {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    title: 'Clubnacht',
    start_date: '2026-12-11T21:00:00Z', // 22:00 Wien
    end_date: '2026-12-12T03:00:00Z', // 04:00 Wien
    location_name: 'Club',
    address: null,
    postal_code: '8020',
    latitude: 47.07,
    longitude: 15.43,
  } as Event;
  const plan = {
    id: 'p', user_id: 'u', name: 'Nacht', plan_date: '2026-12-11', note: null, visibility: 'private',
    tickets_status: 'done', arrival_status: 'done', arrival_mode: 'auto', arrival_from: 'Mühldorf · Kärnten',
    accommodation_status: 'skip', accommodation_city: null, reminder_7d: true, reminder_1d: true, reminder_3h: true,
    created_at: '', updated_at: '', events: [ev], event_count: 1,
  } as unknown as PlanWithEvents;
  const build = (now: string) =>
    buildCompanion({
      plan,
      event: ev,
      now: new Date(now),
      weather: null,
      nearby: [],
      group: null,
      route: { durationMin: 60, distanceKm: 70, from: { id: 'g:20624', label: 'Mühldorf · Kärnten' } },
    });

  it('bleibt live bis zum Ende, auch am Folgetag', () => {
    const c = build('2026-12-12T01:00:00Z'); // 02:00 Wien, Folgetag
    expect(c.daysUntil).toBe(-1);
    expect(c.phase).toBe('live');
    expect(build('2026-12-12T03:30:00Z').phase).toBe('after');
  });

  it('nennt die Gemeinde der Fahrzeit und zeigt den Startort lesbar', () => {
    const c = build('2026-12-11T10:00:00Z');
    expect(c.travel?.fromPlace).toEqual({ id: 'g:20624', label: 'Mühldorf · Kärnten' });
    expect(c.timeline[0].sub).toBe('Mit dem Auto ab Mühldorf, Kärnten, 60 Min.');
    expect(new URL(c.travel!.routeUrl!).searchParams.get('origin')).toBe('Mühldorf, Kärnten');
  });
});

describe('analyticsConsent', () => {
  it('Website unverändert, App nur mit Zustimmung', () => {
    expect(analyticsConsent({ client: undefined, consent: undefined, bearer: false })).toBe('store');
    expect(analyticsConsent({ client: 'app', consent: undefined, bearer: false })).toBe('drop');
    expect(analyticsConsent({ client: 'app', consent: true, bearer: false })).toBe('store');
    expect(analyticsConsent({ client: undefined, consent: undefined, bearer: true })).toBe('drop');
    expect(analyticsConsent({ client: 'app', consent: true, bearer: true })).toBe('check_account');
    expect(analyticsConsent({ client: undefined, consent: false, bearer: false })).toBe('drop');
  });
});

describe('App-Links', () => {
  it('ohne /auth: die Website braucht ihre Rückkehr-Adressen selbst', () => {
    expect(APP_LINK_PATHS).not.toContain('/auth/*');
    const paths = appleAppSiteAssociation('ABCDE12345')!.applinks.details[0].components.map(c => c['/']);
    expect(paths.some(p => p.includes('/auth'))).toBe(false);
  });
});
