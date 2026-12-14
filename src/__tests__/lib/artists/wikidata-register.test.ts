/**
 * Abruf des Künstlerregisters (wikidata-register.ts): Stapel, Kennung,
 * Wartezeiten, Fehler.
 */
import { describe, expect, it, vi } from 'vitest';
import { lookupRegister, REGISTER_BATCH, retryAfterSeconds, WIKIDATA_SPARQL_URL } from '@/lib/artists/wikidata-register';
import { nameKey } from '@/lib/artists/title-link';
import type { Candidate } from '@/lib/artists/title-discovery';

const cand = (display: string): Candidate => ({ key: nameKey(display), display, places: 2, events: 2, sameProgram: 2, tribute: false });
const answer = (names: string[]) => ({
  ok: true,
  status: 200,
  headers: new Headers(),
  json: async () => ({ results: { bindings: names.map((n, i) => ({ name: { value: n }, item: { value: `http://www.wikidata.org/entity/Q${i + 1}` }, kind: { value: 'person' } })) } }),
});
const failure = (status: number, retryAfter?: string) => ({ ok: false, status, headers: new Headers(retryAfter ? { 'retry-after': retryAfter } : {}), json: async () => ({}) });

describe('retryAfterSeconds', () => {
  it('nimmt die Angabe des Servers, begrenzt sie und hat einen Standard', () => {
    expect(retryAfterSeconds('16')).toBe(16);
    expect(retryAfterSeconds('9999')).toBe(120);
    expect(retryAfterSeconds(null)).toBe(10);
    expect(retryAfterSeconds('bald')).toBe(10);
  });
});

describe('lookupRegister', () => {
  it('fragt in Stapeln, einer nach dem anderen, mit Kennung und Pause', async () => {
    const candidates = Array.from({ length: REGISTER_BATCH + 5 }, (_, i) => cand(`Name Nummer${String.fromCharCode(65 + (i % 26))}${i}`));
    const fetchImpl = vi.fn(async () => answer(['Name NummerA0']));
    const sleep = vi.fn(async () => {});
    const matches = await lookupRegister(candidates, { fetchImpl: fetchImpl as unknown as typeof fetch, sleep });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(WIKIDATA_SPARQL_URL);
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['User-Agent']).toMatch(/^lasstreffen-kuenstlerregister\/\d+\.\d+ \(https:\/\/[^)]+\/quellen\) bot$/);
    expect(decodeURIComponent(String(init.body))).toContain('"Name NummerA0"@de');
    expect(matches).toHaveLength(2);
  });

  it('ein eigener User-Agent ersetzt die Kennung (lokale Probeläufe)', async () => {
    const fetchImpl = vi.fn(async () => answer([]));
    await lookupRegister([cand('Bernd Stelter')], { fetchImpl: fetchImpl as unknown as typeof fetch, userAgent: 'probe/0.1', sleep: async () => {} });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('probe/0.1');
  });

  it('wartet bei 429 so lange, wie der Server sagt, und versucht es erneut', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(failure(429, '16'))
      .mockResolvedValueOnce(answer(['Bernd Stelter']));
    const sleep = vi.fn(async () => {});
    const matches = await lookupRegister([cand('Bernd Stelter')], { fetchImpl: fetchImpl as unknown as typeof fetch, sleep });
    expect(sleep).toHaveBeenCalledWith(16000);
    expect(matches.map(m => m.name)).toEqual(['Bernd Stelter']);
  });

  it('wirft, wenn das Register nicht antwortet: ein Ausfall ist kein „kein Eintrag“', async () => {
    const down = vi.fn(async () => failure(503));
    await expect(lookupRegister([cand('Bernd Stelter')], { fetchImpl: down as unknown as typeof fetch, sleep: async () => {} })).rejects.toThrow(/HTTP 503/);
    expect(down).toHaveBeenCalledTimes(5);
    const forbidden = vi.fn(async () => failure(403));
    await expect(lookupRegister([cand('Bernd Stelter')], { fetchImpl: forbidden as unknown as typeof fetch, sleep: async () => {} })).rejects.toThrow(/HTTP 403/);
    expect(forbidden).toHaveBeenCalledTimes(1);
  });

  it('ohne Kandidaten kein Abruf', async () => {
    const fetchImpl = vi.fn();
    expect(await lookupRegister([], { fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
