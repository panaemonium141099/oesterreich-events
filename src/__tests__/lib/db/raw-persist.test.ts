import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { persistRawEvents, rawContentHash } from '@/lib/db/raw-persist';
import { POSTGREST_MAX_ROWS } from '@/lib/db/fetch-all';
import type { ScrapedEvent } from '@/types/events';

// Befund 2026-11-30: Der Abgleich las alle Fassungen von 200 Event-IDs auf
// einmal. Ab fünf Fassungen je ID kappte PostgREST bei 1000 Zeilen, die
// passende Fassung fehlte, und jeder stündliche feratel-Sync legte eine
// Kopie an (2,27 Mio. Zeilen für 252.746 Quellenstände, 8,2 GB).

interface Row {
  id: string;
  source_name: string;
  source_event_id: string | null;
  content_hash: string;
}

/** raw_events hinter einem PostgREST, das jede Antwort bei 1000 Zeilen kappt. */
function fakeClient(table: Row[]) {
  let next = table.length;
  const inserted: Row[] = [];
  const client = {
    from: () => ({
      select: () => {
        const filters: Array<[keyof Row, Set<unknown>]> = [];
        const q = {
          in(col: keyof Row, vals: unknown[]) {
            filters.push([col, new Set(vals)]);
            return q;
          },
          order() {
            return q;
          },
          range(from: number, to: number) {
            const hits = table
              .filter((r) => filters.every(([c, s]) => s.has(r[c])))
              .sort((a, b) => a.id.localeCompare(b.id));
            const end = Math.min(to + 1, from + POSTGREST_MAX_ROWS);
            return Promise.resolve({ data: hits.slice(from, end), error: null });
          },
        };
        return q;
      },
      insert: (rows: Array<Omit<Row, 'id'>>) => ({
        select: () => {
          const out = rows.map((r) => ({ ...r, id: `r${String(next++).padStart(8, '0')}` }));
          inserted.push(...out);
          table.push(...out);
          return Promise.resolve({ data: out, error: null });
        },
      }),
    }),
  };
  return { client: client as unknown as SupabaseClient, inserted };
}

const ev = (i: number): ScrapedEvent =>
  ({
    source_name: 'feratel-deskline',
    source_id: `fd-${i}`,
    title: `Konzert ${i}`,
    start_date: '2026-12-05T19:00:00+01:00',
  }) as unknown as ScrapedEvent;

describe('persistRawEvents', () => {
  it('legt für unveränderte Events keine Kopie an, auch bei vielen alten Fassungen', async () => {
    const events = Array.from({ length: 200 }, (_, i) => ev(i));
    const table: Row[] = [];
    let n = 0;
    for (const e of events) {
      // sechs ältere Fassungen je Event (200 × 6 = 1200 > 1000) …
      for (let v = 0; v < 6; v++) {
        table.push({ id: `a${String(n++).padStart(8, '0')}`, source_name: e.source_name, source_event_id: e.source_id, content_hash: `alt-${v}-${e.source_id}` });
      }
      // … und die aktuelle, die nach den alten sortiert.
      table.push({ id: `z${String(n++).padStart(8, '0')}`, source_name: e.source_name, source_event_id: e.source_id, content_hash: rawContentHash(e) });
    }
    const { client, inserted } = fakeClient(table);

    const res = await persistRawEvents(client, 'run-1', events);

    expect(inserted).toHaveLength(0);
    expect(res.written).toBe(0);
    expect(res.failed.size).toBe(0);
    expect(res.ids.size).toBe(200);
    for (const e of events) expect(res.ids.get(`${e.source_name}::${e.source_id}`)).toMatch(/^z/);
  });

  it('findet den Quellenstand auch, wenn derselbe Hash schon mehr als 1000 Mal liegt', async () => {
    const e = ev(1);
    const table: Row[] = Array.from({ length: 1500 }, (_, i) => ({
      id: `k${String(i).padStart(8, '0')}`,
      source_name: 'andere-quelle',
      source_event_id: `x-${i}`,
      content_hash: rawContentHash(e),
    }));
    table.push({ id: 'z00000000', source_name: e.source_name, source_event_id: e.source_id, content_hash: rawContentHash(e) });
    const { client, inserted } = fakeClient(table);

    const res = await persistRawEvents(client, 'run-1', [e]);

    expect(inserted).toHaveLength(0);
    expect(res.ids.get(`${e.source_name}::${e.source_id}`)).toBe('z00000000');
  });

  it('schreibt einen neuen Quellenstand, wenn sich der Inhalt geändert hat', async () => {
    const e = ev(1);
    const { client, inserted } = fakeClient([
      { id: 'a1', source_name: e.source_name, source_event_id: e.source_id, content_hash: 'alter-hash' },
    ]);

    const res = await persistRawEvents(client, 'run-1', [e]);

    expect(inserted).toHaveLength(1);
    expect(res.written).toBe(1);
    expect(res.ids.get(`${e.source_name}::${e.source_id}`)).toBe(inserted[0].id);
  });
});
