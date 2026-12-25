import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MapEventPanel, sortForPanel } from '@/components/MapV3/MapEventPanel';
import type { Event } from '@/types/events';

vi.mock('@/lib/v4/use-detail-hydration', () => ({ useDetailHydration: (events: Event[]) => events }));
vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });

const event = (id: string, day: string, extra: Partial<Event> = {}) =>
  ({ id, title: `Event ${id}`, slug: id, start_date: `${day}T18:00:00Z`, category: 'Konzerte', location_name: 'Halle', bundesland: 'wien', ...extra }) as unknown as Event;

describe('sortForPanel', () => {
  it('Anzeigen zuerst, dann nach Tag, Laufendes zählt für heute', () => {
    const list = [event('spaet', '2026-11-09'), event('heute', '2026-11-05', { event_score: 90 }), event('laeuft', '2026-10-01', { event_score: 10 }), event('anzeige', '2026-12-01')];
    expect(sortForPanel(list, (e) => e.id === 'anzeige', '2026-11-05').map((e) => e.id)).toEqual(['anzeige', 'heute', 'laeuft', 'spaet']);
  });
});

describe('MapEventPanel', () => {
  const base = { title: 'Bezirk Gmunden', when: 'am Samstag und Sonntag', loading: false, boostedIds: new Set<string>(), selected: null, onHover: () => {} };
  it('nennt Bereich, Anzahl und Zeitraum', () => {
    render(<MapEventPanel {...base} events={[event('a', '2026-11-07'), event('b', '2026-11-08')]}/>);
    expect(screen.getByRole('heading', { name: 'Bezirk Gmunden' })).toBeInTheDocument();
    expect(screen.getByText('2 Events am Samstag und Sonntag')).toBeInTheDocument();
  });
  it('kennzeichnet Anzeigen', () => {
    render(<MapEventPanel {...base} events={[event('a', '2026-11-07')]} boostedIds={new Set(['a'])}/>);
    expect(screen.getByText('Anzeige')).toBeInTheDocument();
  });
  it('stellt das gewählte Event nach oben, ohne es doppelt zu zeigen', () => {
    const list = [event('a', '2026-11-07'), event('b', '2026-11-08')];
    render(<MapEventPanel {...base} events={list} selected={{ id: 'b', event: list[1] }}/>);
    expect(screen.getAllByRole('link').map((l) => l.textContent?.match(/Event \w/)?.[0])).toEqual(['Event b', 'Event a']);
  });
});
