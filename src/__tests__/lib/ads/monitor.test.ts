import { describe, expect, it } from 'vitest';
import { deliveryResumed, evaluateAds, limitedOn, median, parseThresholds, resumedHtml, warningsHtml, type AdDailyRow, type MonitorContext, type MonitorThresholds } from '@/lib/ads/monitor';

// Erfundene Werte: die echten stehen nur in der Datenbank.
const T: MonitorThresholds = {
  baselineDays: 5, minPageviews: 10, minAttempts: 10, spikeFactor: 3, waveShare: 0.5, abroadAttemptShare: 0.5,
  minFillRate: 0.5, scriptErrorShare: 0.5, decisionErrorShare: 0.5, misplacedAttempts: 0,
};
const ON = { global: true, units: { blog: true, aktivitaet: true, event: false, uebersicht: true } };
const OFF = { global: false, units: { blog: true, aktivitaet: true, event: false, uebersicht: true } };
const CTX: MonitorContext = { flagsById: new Map([[1, ON], [2, OFF]]), accountLimited: false, auditAgeHours: 1 };
const row = (over: Partial<AdDailyRow>): AdDailyRow => ({
  day: '2026-11-04', site: 'AT', page_type: 'blog', country: 'AT', bot_class: 'unauffaellig', config_id: 1,
  pageviews: 40, init_attempts: 20, ad_views: 38, states: { gefuellt: 18, leer: 2 }, reasons: {}, ...over,
});
const base = ['2026-11-01', '2026-11-02', '2026-11-03'].map((day) => row({ day }));
const ids = (today: Partial<AdDailyRow>[], ctx: Partial<MonitorContext> = {}) =>
  evaluateAds([...base, ...today.map(row)], '2026-11-04', { ...CTX, ...ctx }, T).map((w) => w.id);

describe('deliveryResumed', () => {
  const at = (day: string, gefuellt: number, leer: number, over: Partial<AdDailyRow> = {}) => row({ day, states: { gefuellt, leer }, ...over });
  const low = [at('2026-11-01', 0, 20), at('2026-11-02', 1, 19)];
  const check = (rows: AdDailyRow[]) => deliveryResumed(rows, '2026-11-04', T);

  it('meldet den ersten guten Tag nach schwachen Tagen', () => {
    expect(check([...low, at('2026-11-04', 18, 2)])).toEqual({
      day: '2026-11-04', filled: 18, measured: 20, before: { day: '2026-11-02', filled: 1, measured: 20 },
    });
  });
  it('meldet nur einmal: am zweiten guten Tag nichts mehr', () => {
    expect(check([...low, at('2026-11-03', 15, 5), at('2026-11-04', 18, 2)])).toBeNull();
  });
  it('schweigt, solange Google wenig liefert, und bei durchgehend normalen Tagen', () => {
    expect(check([...low, at('2026-11-04', 2, 18)])).toBeNull();
    expect(check([at('2026-11-03', 18, 2), at('2026-11-04', 18, 2)])).toBeNull();
    expect(check(low)).toBeNull();
    expect(check([at('2026-11-04', 18, 2)])).toBeNull();
  });
  it('kleine Stichproben zählen nicht, weder heute noch als Vergleich', () => {
    expect(check([...low, at('2026-11-04', 5, 0)])).toBeNull();
    // Der gute 03.11. hatte zu wenige Messungen: Vergleich bleibt der 02.11.
    expect(check([...low, at('2026-11-03', 3, 0), at('2026-11-04', 18, 2)])?.before.day).toBe('2026-11-02');
  });
  it('zählt alle Zeilen eines Tages zusammen und nur die Seite für Österreich', () => {
    expect(check([...low, at('2026-11-04', 9, 1), at('2026-11-04', 9, 1, { page_type: 'event' })])?.filled).toBe(18);
    expect(check([...low, at('2026-11-04', 18, 2, { site: 'DE' })])).toBeNull();
  });
  it('die Mail nennt Anteil, Tag und Vergleich', () => {
    const html = resumedHtml(check([...low, at('2026-11-04', 18, 2)])!);
    expect(html).toContain('90 %');
    expect(html).toContain('18 von 20');
    expect(html).toContain('5 %');
    expect(html).toContain('4.11.2026');
  });
});

describe('evaluateAds', () => {
  it('ein normaler Tag meldet nichts', () => expect(ids([{}])).toEqual([]));
  it('fehlende Tagessumme', () => expect(ids([])).toEqual(['keine_daten']));
  it('Werbung auf ausgeschalteten Seiten', () => {
    expect(ids([{}, { page_type: 'event', init_attempts: 1, states: {} }])).toContain('falsche_seite');
    expect(ids([{}, { page_type: 'uebrige', init_attempts: 1, states: {} }])).toContain('falsche_seite');
  });
  it('jede Zahl zählt gegen die Schalter ihrer Zeit', () => {
    // Notaus um Mittag: die Versuche vom Vormittag waren erlaubt, die danach nicht.
    expect(ids([{}, { config_id: 2, init_attempts: 0, ad_views: 0, states: {} }])).toEqual([]);
    expect(ids([{}, { config_id: 2, init_attempts: 3 }])).toContain('falsche_seite');
  });
  it('eingebrochene Versuche und ausgefallener Audit', () => {
    expect(ids([{ init_attempts: 0, states: { nicht_faehig: 38 }, reasons: { schutz: 38 } }])).toEqual(['einbruch']);
    expect(ids([{}], { auditAgeHours: 9 })).toEqual(['audit']);
    expect(ids([{}], { auditAgeHours: null })).toEqual(['audit']);
  });
  it('während einer Einschränkung ist wenig Auslieferung kein Alarm', () => {
    expect(ids([{ states: { gefuellt: 1, leer: 19 } }], { accountLimited: true })).toEqual([]);
  });
  it('Bot-Welle und ihre Versuche', () => {
    const w = ids([{}, { bot_class: 'welle', country: 'US', pageviews: 400, init_attempts: 90, states: {} }]);
    expect(w).toEqual(expect.arrayContaining(['welle', 'bot_versuche', 'traffic_sprung', 'ausland']));
  });
  it('schwache Füllung, Skriptfehler, Doppelte, Entscheidungsfehler', () => {
    expect(ids([{ states: { gefuellt: 1, leer: 19 } }])).toContain('fuellung');
    expect(ids([{ states: { skript_fehler: 30, gefuellt: 5 } }])).toContain('skript');
    expect(ids([{ states: { gefuellt: 20, doppelt: 1 } }])).toContain('initialisierung');
    expect(ids([{ reasons: { fehler: 30 } }])).toContain('entscheidung');
  });
  it('kleine Stichproben lösen nichts aus', () => {
    expect(ids([{ pageviews: 5, init_attempts: 3, ad_views: 5, states: { leer: 3 }, country: 'US' }])).toEqual([]);
  });
  it('ausgefallene Messung', () => expect(ids([{ ad_views: 0, states: {} }])).toContain('messung'));
  it('Mail nennt alle Angaben und maskiert HTML', () => {
    const [w] = evaluateAds([...base], '2026-11-04', CTX, T);
    const html = warningsHtml([{ ...w, value: '<b>' }]);
    for (const label of ['Tag', 'Bereich', 'Wert', 'Vergleich', 'Abweichung', 'Stichprobe', 'Mögliche Erklärung', 'Empfehlung']) {
      expect(html).toContain(`${label}:`);
    }
    expect(html).toContain('&lt;b&gt;');
  });
  it('der Kontostand gilt für den geprüften Tag, nicht für heute', () => {
    const v = [
      { valid_from: '2026-11-01T10:00:00Z', account: { limit: 'eingeschraenkt' } },
      { valid_from: '2026-11-03T10:00:00Z', account: { limit: 'frei' } },
    ];
    expect(['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map((d) => limitedOn(d, v)))
      .toEqual([false, true, true, true, false]);
  });
  it('unvollständige Grenzwerte gelten nicht', () => {
    expect(parseThresholds({ ...T })).not.toBeNull();
    expect(parseThresholds({ ...T, spikeFactor: undefined })).toBeNull();
    expect(parseThresholds({ ...T, spikeFactor: 0 })).toBeNull();
    expect(parseThresholds(null)).toBeNull();
    expect(median([3, 1, 2, 10])).toBe(2.5);
  });
});
