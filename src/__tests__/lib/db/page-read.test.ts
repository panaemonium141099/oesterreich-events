import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { readForPage, unmemoized } from '@/lib/db/page-read';

const timeout = { data: null, error: { message: 'canceling statement due to statement timeout' } };
const rows = { data: [{ id: 'a' }], error: null };

/** Abfrage wie von supabase-js: wartbar, mit abortSignal. */
function query(result: unknown, signals: AbortSignal[]) {
  const q = {
    abortSignal(signal: AbortSignal) { signals.push(signal); return q; },
    then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad),
  };
  return q as unknown as PromiseLike<typeof rows | typeof timeout>;
}

describe('readForPage', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('wiederholt nach einem Fehler, jede Wiederholung mit eigenem Signal', async () => {
    const signals: AbortSignal[] = [];
    const answers = [timeout, timeout, rows];
    const res = await readForPage('test', () => query(answers.shift(), signals), [0, 0]);
    expect(res.data).toEqual([{ id: 'a' }]);
    // Der erste Versuch darf zusammengelegt werden (Metadaten und Seite fragen dasselbe).
    expect(signals).toHaveLength(2);
    expect(signals[0]).not.toBe(signals[1]);
  });

  it('wirft nach dem letzten Versuch, statt leer zu antworten', async () => {
    let calls = 0;
    await expect(readForPage('hub niederoesterreich', () => { calls++; return query(timeout, []); }, [0, 0]))
      .rejects.toThrow(/hub niederoesterreich.*statement timeout/);
    expect(calls).toBe(3);
  });

  it('lässt Werte ohne abortSignal unverändert', () => {
    const p = Promise.resolve(rows);
    expect(unmemoized(p)).toBe(p);
  });
});

describe('Listen-Seiten speichern einen Datenbankfehler nie als leere Seite', () => {
  it.each([
    'src/lib/landing-data.ts',
    'src/lib/student-data.ts',
    'src/lib/was-tun/loaders.ts',
    'src/app/[locale]/gemeinde/[slug]/page.tsx',
    'src/app/[locale]/thema/[slug]/page.tsx',
  ])('%s liest über readForPage', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src).toMatch(/await (?:Promise\.all\(\[\s*)?readForPage/);
    expect(src).not.toMatch(/if \(error \|\| !data\) return/);
  });
});
