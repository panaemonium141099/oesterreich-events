/**
 * Künstler aus den Titeln entdecken (title-discovery.ts): Kandidaten,
 * Register-Abfrage, Entscheidung, Abgleich mit dem Bestand. Die Titel sind
 * echte DE-Titel aus Prod (14.12.2026).
 */
import { describe, expect, it } from 'vitest';
import {
  buildRegisterQuery,
  decide,
  findCandidates,
  leadAndProgram,
  parseRegisterResult,
  searchVariants,
  tidyName,
  toLookUp,
  type Candidate,
  type DiscoveryEvent,
  type RegisterMatch,
} from '@/lib/artists/title-discovery';
import { nameKey } from '@/lib/artists/title-link';

const FEED = new Set(['olaf schubert', 'die schlumpfe das musical', 'max raabe', 'juli'].map(n => n));
const at = (place: string, ...titles: string[]): DiscoveryEvent[] => titles.map(title => ({ title, place }));
const keys = (c: Candidate[]) => c.map(x => x.key);

describe('leadAndProgram', () => {
  it('Titelanfang bis zum ersten Trenner, Programm bis zum nächsten', () => {
    expect(leadAndProgram('Bernd Stelter – Sonne im Herzen, Blödsinn im Kopp')).toMatchObject({
      lead: ['bernd', 'stelter'],
      program: ['sonne', 'im', 'herzen', 'blodsinn', 'im', 'kopp'],
    });
    expect(leadAndProgram('William Wahl "wahlweise" (Klavierkabarett)')).toMatchObject({ lead: ['william', 'wahl'], program: ['wahlweise'] });
    expect(leadAndProgram('Rüdiger Hoffmann')).toMatchObject({ lead: ['rudiger', 'hoffmann'], program: [] });
  });

  it('Vermerke vor dem Namen entfallen', () => {
    expect(leadAndProgram('AUSVERKAUFT -- Christoph Sieber: "Weitermachen!"')).toMatchObject({ lead: ['christoph', 'sieber'], program: ['weitermachen'], labelled: true });
    expect(leadAndProgram('Ausverkauft')).toMatchObject({ lead: ['ausverkauft'], labelled: false });
  });
});

describe('findCandidates', () => {
  it('dasselbe Programm in zwei Gemeinden macht den Titelanfang zum Kandidaten', () => {
    const c = findCandidates([
      ...at('05315000', 'Bernd Stelter – Sonne im Herzen, Blödsinn im Kopp'),
      ...at('05111000', 'BERND STELTER – Sonne im Herzen, Blödsinn im Kopp', 'Bernd Stelter'),
      ...at('05112000', 'Bernd Stelter'),
    ], FEED);
    expect(c).toEqual([{ key: 'bernd stelter', display: 'Bernd Stelter', places: 3, events: 4, sameProgram: 2, tribute: false }]);
  });

  it('Allerweltstitel haben kein gemeinsames Programm', () => {
    const c = findCandidates([
      ...at('a', 'St. Martin - Laternenumzug der Kita', 'Tag der offenen Tür - Sportschule Kimpfel', 'Offenes Singen'),
      ...at('b', 'St. Martin: Umzug mit Feuer', 'Tag der offenen Tür - Feuerwehr', 'Offenes Singen'),
      ...at('c', 'St. Martin', 'Tag der offenen Tür', 'Offenes Singen - im Advent'),
    ], FEED);
    expect(c).toEqual([]);
  });

  it('dasselbe Programm in derselben Gemeinde reicht nicht', () => {
    expect(findCandidates(at('a', 'Arnulf Rating - Jahrespresseschau', 'Arnulf Rating - Jahrespresseschau'), FEED)).toEqual([]);
  });

  it('was der Feed kennt, wird nicht neu entdeckt: gleicher Name, Anfang eines Feed-Namens, Feed-Name mit Zusatz', () => {
    const c = findCandidates([
      ...at('a', 'Olaf Schubert - Jetzt oder Now', 'Die Schlümpfe – Das große Abenteuer', 'Max Raabe und Palast Orchester - Hummel streicheln', 'Juli Zeh - Lesung: Zwischen Welten'),
      ...at('b', 'Olaf Schubert - Jetzt oder Now', 'Die Schlümpfe – Das große Abenteuer', 'Max Raabe und Palast Orchester - Hummel streicheln', 'Juli Zeh - Lesung: Zwischen Welten'),
    ], FEED);
    // „Juli“ ist ein Feed-Name aus einem Wort: „Juli Zeh“ bleibt eine eigene Kandidatin.
    expect(keys(c)).toEqual(['juli zeh']);
  });

  it('zwei bis fünf Wörter, keine Zahl, mindestens sechs Buchstaben', () => {
    const titles = ['Kasalla - Live 2027', '3 Tenöre - Gala', 'Ed Go - Unplugged im Club', 'Der Herr der Ringe und der Hobbit - Das Konzert', 'Simon & Jan - Heiße Luft'];
    const c = findCandidates([...at('a', ...titles), ...at('b', ...titles)], FEED);
    expect(keys(c)).toEqual(['simon und jan']);
  });

  it('nennt der Titel selbst jemanden, ist der Anfang der Name der Show: kein Beleg', () => {
    const show = 'Generation Sex! - Comedyshow mit Tatjana Meissner';
    const tribute = 'Udo Jürgens – Das Konzert mit Alex Parker';
    expect(findCandidates([...at('a', show, tribute), ...at('b', show, tribute)], FEED)).toEqual([]);
    // „mit den Eltern“ und „nicht mehr mit“ nennen niemanden.
    const a = 'André Herrmann - "Nochmal Urlaub mit den Eltern" Lesetour';
    const b = 'Anna Piechotta - Ich komm nicht mehr mit';
    expect(keys(findCandidates([...at('a', a, b), ...at('b', a, b)], FEED))).toEqual(['andre herrmann', 'anna piechotta']);
  });

  it('Events ohne Gemeinde zählen nicht', () => {
    const e: DiscoveryEvent[] = [{ title: 'Pam Pengco – In der Unruhe liegt die Kraft', place: null }, { title: 'Pam Pengco – In der Unruhe liegt die Kraft', place: '' }];
    expect(findCandidates(e, FEED)).toEqual([]);
  });

  it('Schreibweise: die häufigste im Original; Tribute-Programm, wenn mindestens die Hälfte der Titel verweist', () => {
    const c = findCandidates([
      ...at('a', 'Burak Çebi - Eine Hommage an Ludovico Einaudi', 'ONKeL fISCH "ONKeL fISCH blickt zurück"'),
      ...at('b', 'Burak Çebi - Eine Hommage an Ludovico Einaudi', 'ONKeL fISCH "ONKeL fISCH blickt zurück"'),
      ...at('c', 'BURAK ÇEBI', 'Onkel Fisch'),
    ], FEED);
    expect(c.map(x => [x.display, x.tribute])).toEqual([['Burak Çebi', true], ['ONKeL fISCH', false]]);
  });

  it('Kandidaten mit den meisten Gemeinden zuerst', () => {
    const c = findCandidates([
      ...at('a', 'Lisa Feller - Schön für dich!', 'Sven Bensmann: Svenomenal'),
      ...at('b', 'Lisa Feller - Schön für dich!', 'Sven Bensmann: Svenomenal'),
      ...at('c', 'Sven Bensmann'),
    ], FEED);
    expect(keys(c)).toEqual(['sven bensmann', 'lisa feller']);
  });
});

describe('tidyName und searchVariants', () => {
  it('durchgehend groß wird normal, gemischte Schreibweisen bleiben', () => {
    expect(tidyName('BERND STELTER')).toBe('Bernd Stelter');
    expect(tidyName('ULLA MEINECKE-SCHMIDT')).toBe('Ulla Meinecke-Schmidt');
    expect(tidyName('ONKeL fISCH')).toBe('ONKeL fISCH');
    expect(tidyName('die feisten')).toBe('die feisten');
  });

  it('gesucht wird unter der Schreibweise der Titel und ihrer normalen Form', () => {
    expect(searchVariants({ display: 'ORANGE BLUE' })).toEqual(['ORANGE BLUE', 'Orange Blue']);
    expect(searchVariants({ display: 'Bernd Stelter' })).toEqual(['Bernd Stelter']);
  });
});

describe('buildRegisterQuery', () => {
  const q = buildRegisterQuery(['Bernd Stelter', 'Die "Feisten"']);

  it('sucht Label und Alias auf Deutsch und Englisch, Anführungszeichen geschützt', () => {
    expect(q).toContain('"Bernd Stelter"@de "Bernd Stelter"@en');
    expect(q).toContain('"Die \\"Feisten\\""@de');
    expect(q).toContain('{ ?item rdfs:label ?name } UNION { ?item skos:altLabel ?name }');
  });

  it('Mensch: lebend und mit künstlerischem Beruf; Gruppe: Musikgruppe, Comedy-Gruppe oder Duo, kein Musikwerk gleichen Namens', () => {
    expect(q).toContain('?item wdt:P31 wd:Q5 .');
    expect(q).toContain('FILTER NOT EXISTS { ?item wdt:P570 ?died }');
    expect(q).toContain('FILTER EXISTS { ?item wdt:P106/wdt:P279* wd:Q483501 }');
    expect(q).toContain('VALUES ?root { wd:Q215380 wd:Q19314966 wd:Q10648343 }');
    expect(q).toContain('FILTER NOT EXISTS { ?work rdfs:label ?name . ?work wdt:P31/wdt:P279* wd:Q105543609 }');
  });
});

const binding = (name: string, id: string, kind: string, label?: string) => ({
  name: { value: name },
  item: { value: `http://www.wikidata.org/entity/${id}` },
  kind: { value: kind },
  ...(label ? { label: { value: label } } : {}),
});

describe('parseRegisterResult', () => {
  it('liest Treffer, jeden Eintrag je Schreibweise einmal', () => {
    const json = { results: { bindings: [
      binding('Bernd Stelter', 'Q824293', 'person', 'Bernd Stelter'),
      binding('Bernd Stelter', 'Q824293', 'person', 'Bernd Stelter'),
      binding('Zucchini Sistaz', 'Q1', 'group'),
      binding('Kaputt', 'keine-id', 'person'),
      binding('Kaputt', 'Q2', 'werk'),
    ] } };
    expect(parseRegisterResult(json)).toEqual([
      { name: 'Bernd Stelter', id: 'Q824293', kind: 'person', label: 'Bernd Stelter' },
      { name: 'Zucchini Sistaz', id: 'Q1', kind: 'group', label: null },
    ]);
  });

  it('eine Antwort ohne Ergebnisliste ist ein Fehler, kein „kein Eintrag“', () => {
    expect(() => parseRegisterResult({ error: 'timeout' })).toThrow(/results\.bindings/);
    expect(parseRegisterResult({ results: { bindings: [] } })).toEqual([]);
  });
});

const cand = (display: string, extra: Partial<Candidate> = {}): Candidate =>
  ({ key: nameKey(display), display, places: 3, events: 4, sameProgram: 2, tribute: false, ...extra });
const match = (name: string, id: string, kind: 'person' | 'group', label: string | null): RegisterMatch => ({ name, id, kind, label });

describe('decide', () => {
  it('ohne Treffer abgelehnt', () => {
    expect(decide(cand('TILL FRÖMMEL'), [match('Bernd Stelter', 'Q824293', 'person', 'Bernd Stelter')])).toEqual({
      name_key: 'till frommel', name: 'Till Frömmel', status: 'rejected', external_id: null, kind: null, tribute: false, reason: 'no_entry', places: 3,
    });
  });

  it('angenommen mit dem Label des Registers, auch für die groß geschriebene Schreibweise', () => {
    const d = decide(cand('BERND STELTER'), [match('Bernd Stelter', 'Q824293', 'person', 'Bernd Stelter')]);
    expect(d).toMatchObject({ status: 'accepted', name: 'Bernd Stelter', external_id: 'Q824293', kind: 'person', reason: null });
  });

  it('Bühnenname als Alias: die Schreibweise der Titel bleibt', () => {
    const d = decide(cand('Ausbilder Schmidt'), [match('Ausbilder Schmidt', 'Q1624577', 'person', 'Holger Müller')]);
    expect(d).toMatchObject({ status: 'accepted', name: 'Ausbilder Schmidt', external_id: 'Q1624577' });
  });

  it('mehrere Einträge gleichen Namens: Label vor Alias, dann die kleinste ID', () => {
    const d = decide(cand('Rüdiger Hoffmann'), [
      match('Rüdiger Hoffmann', 'Q95480502', 'person', 'Rüdiger Hoffmann'),
      match('Rüdiger Hoffmann', 'Q2203603', 'person', 'Rüdiger Hoffmann'),
      match('Rüdiger Hoffmann', 'Q100', 'person', 'Hoffmann, R.'),
    ]);
    expect(d.external_id).toBe('Q2203603');
  });

  it('Tribute-Kennzeichen und Gemeinden des Kandidaten gehen mit', () => {
    const d = decide(cand('Burak Çebi', { tribute: true, places: 8 }), [match('Burak Çebi', 'Q5', 'person', 'Burak Çebi')]);
    expect(d).toMatchObject({ tribute: true, places: 8 });
  });
});

describe('toLookUp', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const row = (name: string, status: string, reason: string | null, checked_at: string) => ({ name_key: nameKey(name), status, reason, checked_at });

  it('neue Kandidaten ja; angenommene, von Hand abgelehnte und frisch abgelehnte nein', () => {
    const candidates = ['Bernd Stelter', 'Till Frömmel', 'Marvin Hoffmann', 'Generation Sex', 'Lisa Feller'].map(n => cand(n));
    const rows = [
      row('Bernd Stelter', 'accepted', null, '2026-11-01T00:00:00Z'),
      row('Till Frömmel', 'rejected', 'no_entry', '2026-12-01T00:00:00Z'),
      row('Marvin Hoffmann', 'rejected', 'no_entry', '2026-11-01T00:00:00Z'),
      row('Generation Sex', 'rejected', 'manual', '2026-01-01T00:00:00Z'),
    ];
    expect(toLookUp(candidates, rows, now, 100).map(c => c.display)).toEqual(['Marvin Hoffmann', 'Lisa Feller']);
  });

  it('höchstens so viele wie das Budget des Laufs', () => {
    const candidates = ['Eins Zwei', 'Drei Vier', 'Fünf Sechs'].map(n => cand(n));
    expect(toLookUp(candidates, [], now, 2)).toHaveLength(2);
    expect(toLookUp(candidates, [], now, 0)).toEqual([]);
  });
});
