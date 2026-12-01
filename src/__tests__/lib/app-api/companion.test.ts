import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_BUFFER_MIN,
  buildCompanion,
  routeOf,
  weatherAt,
  weatherSummary,
  type CompanionInput,
} from '@/lib/app-api/companion';
import { dueReminders, planReminderSchedule } from '@/lib/push/rules';
import type { Event } from '@/types/events';
import type { Plan, PlanWithEvents } from '@/types/plans';

function event(over: Partial<Event> = {}): Event {
  return {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    title: 'Konzert im Orpheum',
    start_date: '2026-12-11T19:00:00+00:00', // Freitag, 20:00 Wien
    end_date: '2026-12-11T21:30:00+00:00',
    location_name: 'Orpheum Graz',
    address: 'Orpheumgasse 8',
    postal_code: '8020',
    latitude: 47.07,
    longitude: 15.43,
    ...over,
  } as Event;
}

function plan(over: Partial<Plan> = {}, events: Event[] = [event()]): PlanWithEvents {
  return {
    id: 'bbbbbbbb-0000-4000-8000-000000000001',
    user_id: 'cccccccc-0000-4000-8000-000000000001',
    name: 'Abend in Graz',
    plan_date: '2026-12-11',
    note: null,
    visibility: 'private',
    tickets_status: 'done',
    arrival_status: 'done',
    arrival_mode: 'auto',
    arrival_from: 'Eisenstadt',
    accommodation_status: 'skip',
    accommodation_city: null,
    reminder_7d: true,
    reminder_1d: true,
    reminder_3h: true,
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-01T10:00:00Z',
    events,
    event_count: events.length,
    ...over,
  };
}

const build = (over: Partial<CompanionInput> & { now: Date }) =>
  buildCompanion({ plan: plan(), event: event(), route: { durationMin: 95, distanceKm: 160.4 }, weather: null, nearby: [], group: null, ...over });

describe('Ablauf und Phase', () => {
  it('rechnet die Abfahrt aus Beginn, Fahrzeit und Puffer', () => {
    const c = build({ now: new Date('2026-12-11T10:00:00Z') });
    expect(c.isToday).toBe(true);
    expect(c.phase).toBe('before');
    // 20:00 Wien minus 95 Min. minus Puffer
    const leave = new Date(Date.parse('2026-12-11T19:00:00Z') - (95 + ARRIVAL_BUFFER_MIN) * 60_000).toISOString();
    expect(c.travel).toMatchObject({ durationMin: 95, distanceKm: 160.4, leaveAt: leave, source: 'mapbox' });
    expect(c.timeline.map(s => [s.key, s.label, s.state])).toEqual([
      ['leave', 'Losfahren', 'next'],
      ['start', 'Beginn um 20:00', 'later'],
      ['end', 'Ende um 22:30', 'later'],
    ]);
    expect(c.timeline[0].sub).toBe('Mit dem Auto ab Eisenstadt, 95 Min.');
  });

  it('wechselt über Anfahrt und live zu danach', () => {
    expect(build({ now: new Date('2026-12-11T17:30:00Z') }).phase).toBe('travel');
    const live = build({ now: new Date('2026-12-11T20:00:00Z') });
    expect(live.phase).toBe('live');
    expect(live.timeline.map(s => s.state)).toEqual(['done', 'now', 'next']);
    expect(build({ now: new Date('2026-12-11T22:00:00Z') }).phase).toBe('after');
    expect(build({ now: new Date('2026-12-12T09:00:00Z') }).phase).toBe('after');
  });

  it('ohne Ende der Quelle gilt das Event drei Stunden als laufend, ohne Schritt „Ende"', () => {
    const e = event({ end_date: null });
    const c = build({ event: e, plan: plan({}, [e]), now: new Date('2026-12-11T21:30:00Z') });
    expect(c.phase).toBe('live');
    expect(c.timeline.map(s => s.key)).toEqual(['leave', 'start']);
  });

  it('Platzhalter-Uhrzeit: kein Ablauf, keine Abfahrt', () => {
    const e = event({ start_date: '2026-12-10T23:00:00Z', end_date: null }); // 00:00 Wien
    const c = build({ event: e, plan: plan({}, [e]), now: new Date('2026-12-11T10:00:00Z') });
    expect(c.timeline).toEqual([]);
    expect(c.travel?.leaveAt).toBeNull();
    expect(c.phase).toBe('before');
  });

  it('Öffis: keine Fahrzeit, aber der ÖBB-Link', () => {
    const c = build({ plan: plan({ arrival_mode: 'oeffis' }), now: new Date('2026-12-11T10:00:00Z') });
    expect(c.travel).toMatchObject({ mode: 'oeffis', durationMin: null, leaveAt: null, source: null });
    expect(new URL(c.travel!.routeUrl!).origin).toBe('https://fahrplan.oebb.at');
    expect(c.timeline.map(s => s.key)).toEqual(['start', 'end']);
  });

  it('Anreise übersprungen: kein Anfahrtsblock', () => {
    expect(build({ plan: plan({ arrival_status: 'skip', arrival_mode: null }), now: new Date('2026-12-11T10:00:00Z') }).travel).toBeNull();
  });

  it('Auto: Route in der Karten-App zum Ort', () => {
    const url = new URL(build({ now: new Date('2026-12-11T10:00:00Z') }).travel!.routeUrl!);
    expect(url.searchParams.get('destination')).toBe('47.07,15.43');
    expect(url.searchParams.get('origin')).toBe('Eisenstadt');
    expect(url.searchParams.get('travelmode')).toBe('driving');
  });

  it('Ort ohne erfundene Hinweise', () => {
    const c = build({ now: new Date('2026-12-05T10:00:00Z') });
    expect(c.isToday).toBe(false);
    expect(c.daysUntil).toBe(6);
    expect(c.venue).toEqual({
      name: 'Orpheum Graz', address: 'Orpheumgasse 8', postalCode: '8020',
      lat: 47.07, lng: 15.43, precision: 'exact', parking: null, notes: null,
    });
  });
});

describe('Wetter und Route aus den Antworten der Dienste', () => {
  it('nimmt die Stunde des Beginns (Wiener Zeit)', () => {
    const body = {
      hourly: {
        time: ['2026-12-11T19:00', '2026-12-11T20:00'],
        temperature_2m: [2.4, 1.6],
        precipitation_probability: [10, 40],
        precipitation: [0, 0.3],
        weather_code: [3, 61],
      },
    };
    expect(weatherAt(body, new Date('2026-12-11T19:00:00Z'))).toEqual({
      at: '2026-12-11T19:00:00.000Z', tempC: 2, precipProbability: 40, precipMm: 0.3, summary: 'Regen', source: 'Open-Meteo',
    });
    expect(weatherAt(body, new Date('2026-12-12T19:00:00Z'))).toBeNull();
    expect(weatherSummary(0)).toBe('klar');
    expect(weatherSummary(75)).toBe('Schnee');
  });

  it('Mapbox: Minuten und km der ersten Route', () => {
    expect(routeOf({ routes: [{ duration: 5712, distance: 160_437 }] })).toEqual({ durationMin: 95, distanceKm: 160.4 });
    expect(routeOf({ routes: [] })).toBeNull();
  });
});

describe('Plan-Erinnerungen bei Platzhalter-Uhrzeit', () => {
  const base = {
    id: 'p', user_id: 'u', name: 'Plan', plan_date: '2026-12-11',
    reminder_7d: false, reminder_1d: true, reminder_3h: true, first_title: 'Fest',
  };
  it('00:00 Wien ist keine Uhrzeit: 3-Stunden-Erinnerung um 9 Uhr am Plantag, nicht am Vorabend', () => {
    const r = planReminderSchedule({ ...base, first_start: '2026-12-10T23:00:00Z' });
    expect(r.map(x => [x.key, x.at.toISOString(), x.title, x.body])).toEqual([
      ['1d', '2026-12-10T17:00:00.000Z', 'Morgen: Fest', 'Morgen ist es so weit.'],
      ['3h', '2026-12-11T08:00:00.000Z', 'Heute: Fest', 'Heute ist es so weit.'],
    ]);
    expect(dueReminders({ ...base, first_start: '2026-12-10T23:00:00Z' }, new Date('2026-12-10T20:30:00Z'))).toEqual([]);
  });
});
