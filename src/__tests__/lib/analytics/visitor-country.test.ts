import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { visitorCountry } from '@/lib/analytics/visitor-country';

function headers(value?: string): Headers {
  const h = new Headers();
  if (value !== undefined) h.set('cf-ipcountry', value);
  return h;
}

describe('visitorCountry', () => {
  it('liest das Länderkürzel aus CF-IPCountry', () => {
    expect(visitorCountry(headers('AT'))).toBe('AT');
    expect(visitorCountry(headers('CN'))).toBe('CN');
  });

  it('normalisiert Schreibweise und Leerraum', () => {
    expect(visitorCountry(headers('at'))).toBe('AT');
    expect(visitorCountry(headers(' de '))).toBe('DE');
  });

  it('kennt Tor als T1', () => {
    expect(visitorCountry(headers('T1'))).toBe('T1');
  });

  it('gibt ohne Header, bei unbekanntem Land und bei Unsinn null zurück', () => {
    expect(visitorCountry(headers())).toBeNull();
    expect(visitorCountry(headers(''))).toBeNull();
    expect(visitorCountry(headers('XX'))).toBeNull();
    expect(visitorCountry(headers('AUT'))).toBeNull();
    expect(visitorCountry(headers('A'))).toBeNull();
    expect(visitorCountry(headers('1T'))).toBeNull();
    expect(visitorCountry(headers("AT'; drop table"))).toBeNull();
  });
});

/**
 * Wächter: beide Schreibwege in `analytics_events` führen das Land. Fehlt es
 * in einem, zählt das Traffic-Audit dessen Zeilen als „Land unbekannt“.
 */
describe('Schreibwege in analytics_events führen visitor_country', () => {
  const routes = ['src/app/api/analytics/route.ts', 'src/app/api/app/v1/signals/route.ts'];

  it.each(routes)('%s', route => {
    const source = readFileSync(join(process.cwd(), route), 'utf8');
    expect(source).toContain("from('analytics_events').insert(");
    expect(source).toMatch(/visitor_country:\s/);
    expect(source).toContain('visitorCountry(request.headers)');
  });
});
