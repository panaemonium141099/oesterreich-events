import { describe, expect, it, vi } from 'vitest';
import de from '../../../../messages/de.json';
import {
  APP_EVENT_MAP_ZOOM,
  toAppEventDetail,
  toAppEventLineup,
  type AppEventDetailContext,
} from '@/lib/app-api/event-detail';
import type { AppTranslate } from '@/lib/app-api/landing';
import type { EventLineupData } from '@/lib/events/event-lineup';
import type { Event } from '@/types/events';

// setup.ts ersetzt next-intl durch eine Attrappe; hier zählen die echten Texte.
const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl');

const ctx: AppEventDetailContext = {
  t: createTranslator({ locale: 'de', messages: de }) as unknown as AppTranslate,
  locale: 'de',
  origin: 'https://example.test',
};

const NOW = new Date('2026-11-05T10:00:00Z');

function event(over: Partial<Event> = {}): Event {
  return {
    id: '11111111-2222-3333-4444-555555555555',
    title: 'Konzert',
    slug: 'konzert',
    start_date: '2026-11-20T19:00:00+00:00',
    end_date: null,
    description: null,
    location_name: 'Gasometer',
    address: 'Guglgasse 8',
    postal_code: '1110',
    bundesland: 'wien',
    country: 'AT',
    category: 'Musik',
    tags: [],
    publish_status: 'published',
    latitude: 48.185,
    longitude: 16.42,
    geocoding_confidence: 'manual',
    location_resolution: null,
    ...over,
  } as unknown as Event;
}

function detail(over: Partial<Event> = {}, context: Partial<AppEventDetailContext> = {}, lineup?: EventLineupData | null) {
  return toAppEventDetail(
    { event: event(over), duplicateSources: [], related: [], successor: null, now: NOW, lineup },
    { ...ctx, ...context },
  );
}

const festival = { slug: 'nova-rock', name: 'Nova Rock' };
const act = (name: string, billing: string | null, day: string | null = null, confidence = 0.9) => ({
  artist_name_raw: name,
  billing,
  day_label: day,
  stage_name: null,
  confidence_score: confidence,
});

describe('Kartenausschnitt im Event-Detail', () => {
  it('liefert bei belegter Position ein Bild mit Pin, um den Ort zentriert', () => {
    const { location } = detail({}, { mapboxToken: 'pk.test' });
    expect(location.mapImage).toContain('https://api.mapbox.com/styles/v1/');
    expect(location.mapImage).toContain('(16.42,48.185)');
    expect(location.mapImage).toContain(`/16.42,48.185,${APP_EVENT_MAP_ZOOM},0/400x220@2x`);
    expect(location.mapImage).toContain('access_token=pk.test');
    expect(location.mapAttribution).toBe('© Mapbox © OpenStreetMap');
  });

  it('liefert ohne Token kein Bild', () => {
    expect(detail().location).toMatchObject({ mapImage: null, mapAttribution: null });
    expect(detail({}, { mapboxToken: null }).location.mapImage).toBeNull();
  });

  it('liefert bei nur ungefährer Position kein Bild (wie Route und Koordinaten)', () => {
    const { location } = detail({ geocoding_confidence: null, location_status: 'municipality_only' } as Partial<Event>, {
      mapboxToken: 'pk.test',
    });
    expect(location).toMatchObject({ mapImage: null, mapAttribution: null, latitude: null, longitude: null });
  });
});

describe('Besetzung im Event-Detail', () => {
  it('ist null, wenn niemand bekannt ist', () => {
    expect(detail().lineup).toBeNull();
    expect(toAppEventLineup(null)).toBeNull();
    expect(toAppEventLineup({ festival, festivalArtists: [], eventArtists: [] })).toBeNull();
  });

  it('gliedert ein Festival-Line-up nach Rolle, Headliner zuerst', () => {
    const lineup = toAppEventLineup({
      festival,
      festivalArtists: [
        act('Vorband', 'support', 'Freitag'),
        act('Unklar', null),
        act('Große Band', 'headliner', 'Samstag'),
        act('Erste Band', 'headliner', 'Freitag'),
        act('Fantasie', 'special guest'),
      ],
      eventArtists: [{ artist_name: 'Nicht gezeigt', artist_image: null }],
    });
    expect(lineup?.festival).toEqual(festival);
    expect(lineup?.groups.map(g => [g.key, g.label, g.artists.map(a => a.name)])).toEqual([
      ['headliner', 'Headliner', ['Erste Band', 'Große Band']],
      ['support', 'Support', ['Vorband']],
      ['unknown', 'Line-up', ['Unklar', 'Fantasie']],
    ]);
    expect(lineup?.groups[0].artists[0]).toEqual({ name: 'Erste Band', day: 'Freitag', stage: null, image: null, slug: null });
  });

  it('nennt denselben Act am selben Tag einmal, an zwei Tagen zweimal', () => {
    const lineup = toAppEventLineup({
      festival,
      festivalArtists: [
        act('Band &amp; Co', 'headliner', 'Freitag', 0.5),
        act('Band & Co', 'headliner', 'Freitag', 0.9),
        act('Band & Co', 'headliner', 'Samstag'),
        act('   ', 'headliner'),
      ],
      eventArtists: [],
    });
    expect(lineup?.groups[0].artists.map(a => [a.name, a.day])).toEqual([
      ['Band & Co', 'Freitag'],
      ['Band & Co', 'Samstag'],
    ]);
  });

  it('zeigt die Künstler des Eventim-Feeds als eine Gruppe, mit Künstlerblatt nur wenn es eines gibt', () => {
    const data: EventLineupData = {
      festival: null,
      festivalArtists: [],
      eventArtists: [
        { artist_name: 'Pizzera &amp; Jaus', artist_image: 'https://img.example/pj.jpg' },
        { artist_name: 'pizzera & jaus', artist_image: null },
        { artist_name: 'Stadthalle', artist_image: ' ' },
      ],
    };
    const lineup = detail({}, { hasArtistPage: slug => slug.startsWith('pizzera') }, data).lineup;
    expect(lineup?.festival).toBeNull();
    expect(lineup?.groups).toHaveLength(1);
    expect(lineup?.groups[0]).toMatchObject({ key: 'artists', label: 'Besetzung' });
    const [first, second] = lineup!.groups[0].artists;
    expect(first).toMatchObject({ name: 'Pizzera & Jaus', image: 'https://img.example/pj.jpg' });
    expect(first.slug).toMatch(/^pizzera/);
    expect(second).toEqual({ name: 'Stadthalle', day: null, stage: null, image: null, slug: null });
    expect(lineup!.groups[0].artists).toHaveLength(2);
  });

  it('gibt ohne Verzeichnis keinen Slug aus', () => {
    const lineup = toAppEventLineup({ festival: null, festivalArtists: [], eventArtists: [{ artist_name: 'Wanda', artist_image: null }] });
    expect(lineup?.groups[0].artists[0].slug).toBeNull();
  });
});
