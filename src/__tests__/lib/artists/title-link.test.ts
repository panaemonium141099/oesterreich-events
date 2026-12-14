/**
 * Künstler über den Titel verknüpfen (title-link.ts): Vokabular aus dem
 * Feed, Regeln je Titel, Allerweltsnamen, Reihen am selben Ort, Abgleich
 * mit dem Bestand. Die Titel sind echte DE-Titel aus Prod (14.12.2026).
 */
import { describe, expect, it } from 'vitest';
import {
  buildVocabulary,
  diffTitleLinks,
  findMentions,
  indexVocabulary,
  pairKey,
  planTitleLinks,
  titleWords,
  TITLE_LINK_SOURCE,
  type FeedArtistRow,
  type LinkEvent,
  type TitleLink,
  nameKey,
  refersToOthers,
  withRegister,
} from '@/lib/artists/title-link';

/** Feed-Zeilen eines Künstlers: zwei Konzerte an zwei Orten, damit er kein Haus ist. */
function feed(id: string, name: string, titles: string[] = [name, name], image: string | null = null): FeedArtistRow[] {
  return titles.map((title, i) => ({
    artist_id: id,
    artist_name: name,
    artist_image: image,
    event: { title, location_name: `Halle ${i}`, category: 'Musik', tags: ['rock'] },
  }));
}

const FEED: FeedArtistRow[] = [
  ...feed('1', 'Olaf Schubert'),
  ...feed('2', 'Heavysaurus'),
  ...feed('3', 'Conny & die Sonntagsfahrer'),
  ...feed('4', 'Spider Murphy Gang'),
  ...feed('5', 'Joja Wendt'),
  ...feed('6', 'Forever Young'),
  ...feed('7', 'Roland Kaiser'),
  ...feed('8', 'Sting'),
  ...feed('9', 'Bob Dylan'),
  ...feed('10', 'Bon Jovi'),
  ...feed('11', 'Stahlzeit', ['STAHLZEIT - Die Rammstein Tribute Show', 'Stahlzeit - Rammstein Tribute']),
  ...feed('12', 'Bastian Bielendorfer'),
  ...feed('13', 'Andy Borg'),
  ...feed('14', 'Marc Pircher'),
  ...feed('15', 'Juli'),
  ...feed('16', 'Ich war noch niemals in New York'),
  ...feed('17', 'Let’s Dance'),
  ...feed('18', 'Howard Carpendale', ['Howard Carpendale - Live 2027', 'Hello! Again? - Das Musical mit den Songs von Howard Carpendale', 'Howard Carpendale']),
  ...feed('19', 'Terror'),
  ...feed('20', 'Santiano'),
  ...feed('21', 'Mord im Orientexpress'),
  ...feed('22', 'Jan-Uwe Rogge'),
  ...feed('23', 'Glenn Miller'),
  ...feed('24', 'Glenn Miller Orchestra'),
];
const VOCAB = buildVocabulary(FEED).artists;
const INDEX = indexVocabulary(VOCAB);

/** Regel, nach der der Titel den Künstler nennt (null = nur erwähnt, undefined = nicht gefunden). */
function ruleOf(title: string, name: string) {
  const m = findMentions(title, INDEX).find(x => x.artist.name === name);
  return m ? m.rule : undefined;
}

describe('titleWords', () => {
  it('klein, ohne Diakritika, Apostroph im Wort entfällt, & wird und', () => {
    expect(titleWords('Let’s Dance').map(x => x.w)).toEqual(['lets', 'dance']);
    expect(titleWords('Pizzera & Jaus').map(x => x.w)).toEqual(['pizzera', 'und', 'jaus']);
    expect(titleWords('BÜLENT CEYLAN Diktatürk').map(x => x.w)).toEqual(['bulent', 'ceylan', 'diktaturk']);
    expect(titleWords('Spaß').map(x => x.w)).toEqual(['spass']);
  });

  it('ein Bindestrich trennt nur mit Leerraum daneben', () => {
    expect(titleWords('Jan-Uwe Rogge - Warum Erziehung misslingt').filter(x => x.hard).map(x => x.w)).toEqual(['warum']);
    expect(titleWords('Matthias Walz- „Der böse Mann“').filter(x => x.hard).map(x => x.w)).toEqual(['der']);
  });

  it('Doppelpunkt, Strich, Klammer, Anführung und Schrägstrich beenden ein Titelstück', () => {
    const hard = (t: string) => titleWords(t).filter(x => x.hard).map(x => x.w);
    expect(hard('Landesgartenschau 2027: Annett Louisan')).toEqual(['annett']);
    expect(hard('Kulturarena | Sophie Hunger')).toEqual(['sophie']);
    expect(hard('Tarzan - das Musical (Theater Liberi)')).toEqual(['das', 'theater']);
    expect(hard('Ingo Appelt // Männer Nerven Stark')).toEqual(['manner']);
    expect(hard('ABBA, Queen und Harry Potter')).toEqual([]);
  });
});

describe('buildVocabulary', () => {
  it('Häuser bleiben draußen: der Name ist der Veranstaltungsort', () => {
    const rows: FeedArtistRow[] = [
      { artist_id: 'h', artist_name: 'Burgtheater', artist_image: null, event: { title: 'Faust', location_name: 'Burgtheater', category: 'Kultur & Bühne', tags: ['theater'] } },
      ...feed('1', 'Olaf Schubert'),
    ];
    const v = buildVocabulary(rows);
    expect(v.artists.map(a => a.name)).toEqual(['Olaf Schubert']);
    expect(v.houses).toBe(1);
  });

  it('zu kurze Namen bleiben draußen: ein Wort unter vier Zeichen, insgesamt unter sechs Buchstaben', () => {
    const v = buildVocabulary([...feed('a', 'Pur'), ...feed('b', 'Die 3'), ...feed('c', 'Toto'), ...feed('d', 'Seiler und Speer')]);
    expect(v.artists.map(a => a.name).sort()).toEqual(['Seiler und Speer', 'Toto']);
    expect(v.unusable).toBe(2);
  });

  it('je Name eine ID: die mit den meisten Feed-Zeilen, dann die kleinere', () => {
    const v = buildVocabulary([...feed('900', 'Wanda'), ...feed('77', 'WANDA', ['Wanda', 'Wanda', 'Wanda']), ...feed('5', 'Federspiel'), ...feed('12', 'Federspiel')]);
    expect(v.artists.map(a => `${a.id}:${a.name}`)).toEqual(['5:Federspiel', '77:WANDA']);
  });

  it('Bild aus der ersten Zeile, die eins trägt', () => {
    const rows = [...feed('1', 'Olaf Schubert'), ...feed('1', 'Olaf Schubert', ['Olaf Schubert'], 'https://img/olaf.jpg')];
    expect(buildVocabulary(rows).artists[0].image).toBe('https://img/olaf.jpg');
  });

  it('Tribute-Programm: Name oder mindestens die Hälfte der Feed-Titel, ein einzelner Titel reicht nicht', () => {
    const by = new Map(VOCAB.map(a => [a.name, a]));
    expect(by.get('Stahlzeit')!.tribute).toBe(true);
    expect(by.get('Howard Carpendale')!.tribute).toBe(false);
    expect(by.get('Bon Jovi')!.tribute).toBe(false);
  });
});

describe('findMentions: Titelanfang', () => {
  it('ein Name aus mehreren Wörtern zählt am Anfang, egal was folgt', () => {
    expect(ruleOf('Olaf Schubert JETZT ODER NOW!', 'Olaf Schubert')).toBe('lead');
    expect(ruleOf('OLAF SCHUBERT & SEINE FREUNDE', 'Olaf Schubert')).toBe('lead');
    expect(ruleOf('Olaf Schubert - Jetzt oder Now', 'Olaf Schubert')).toBe('lead');
    expect(ruleOf('Jan Uwe Rogge - Warum Erziehung garantiert misslingt', 'Jan-Uwe Rogge')).toBe('lead');
  });

  it('ein Name aus einem Wort braucht danach einen Trenner, einen Zusatz oder das Titelende', () => {
    expect(ruleOf('HEAVYSAURUS - MISSION DINO POWER TOUR 2027', 'Heavysaurus')).toBe('lead');
    expect(ruleOf('Heavysaurus', 'Heavysaurus')).toBe('lead');
    expect(ruleOf('Heavysaurus 2027', 'Heavysaurus')).toBe('lead');
    expect(ruleOf('Heavysaurus Live', 'Heavysaurus')).toBe('lead');
    expect(ruleOf('HeavySaurus rockt Fronhofen!', 'Heavysaurus')).toBeNull();
    expect(ruleOf('Juli Konzert im Park', 'Juli')).toBeNull();
  });

  it('Vermerke und Jubiläen vor dem Namen zählen nicht als anderer Auftretender', () => {
    expect(ruleOf('Ausgebucht !! Conny & Die Sonntagsfahrer', 'Conny & die Sonntagsfahrer')).toBe('lead');
    expect(ruleOf('50 Jahre SPIDER MURPHY GANG - LIVE!', 'Spider Murphy Gang')).toBe('lead');
    expect(ruleOf('Zusatzshow: Olaf Schubert', 'Olaf Schubert')).toBe('lead');
    expect(ruleOf('Open-Air Stahlzeit', 'Stahlzeit')).toBe('lead');
  });
});

describe('findMentions: letztes Titelstück und „mit“', () => {
  it('ein Name aus mehreren Wörtern zählt als letztes Stück nach einem Trenner', () => {
    expect(ruleOf('Kultur im Park - Joja Wendt', 'Joja Wendt')).toBe('segment');
    expect(ruleOf('Kultursommerkonzert "Joja Wendt"', 'Joja Wendt')).toBe('segment');
    expect(ruleOf('donaufestival – Roland Kaiser live', 'Roland Kaiser')).toBe('segment');
  });

  it('in der Titelmitte steht nach einem Trenner oft das Programm eines anderen', () => {
    expect(ruleOf('Bewie Bauer - „Forever Young – Mit 50 in der 30ger Zone', 'Forever Young')).toBeNull();
    expect(ruleOf('Songs & Stories: "Bob Dylan - Die Zeiten ändern sich"', 'Bob Dylan')).toBeNull();
  });

  it('nach „mit“ oder „by“ am Ende eines Titelstücks', () => {
    expect(ruleOf('Domplatzkonzert mit ROLAND KAISER', 'Roland Kaiser')).toBe('with');
    expect(ruleOf('Schlager und Spaß - mit Andy Borg', 'Andy Borg')).toBe('with');
    expect(ruleOf('Zillertaler Abend mit Marc Pircher -live-', 'Marc Pircher')).toBe('with');
    expect(ruleOf('GameChanger by Bastian Bielendorfer', 'Bastian Bielendorfer')).toBe('with');
    expect(ruleOf('GameChanger by Bastian Bielendorfer - Alles ändert sich schneller', 'Bastian Bielendorfer')).toBe('with');
  });

  it('ein Name aus einem Wort zählt nur am Titelanfang', () => {
    expect(ruleOf('Domplatzkonzert mit STING', 'Sting')).toBeNull();
    expect(ruleOf('Kulturarena Jena | Sting', 'Sting')).toBeNull();
  });
});

describe('findMentions: Erwähnungen und Verweise', () => {
  it('mitten im Satz ist der Name eine Erwähnung', () => {
    expect(ruleOf('Hubertus Rösch "Ein Abend über Bob Dylan"', 'Bob Dylan')).toBeNull();
    expect(ruleOf('Musical Dinner Güstrow ICH WAR NOCH NIEMALS IN NEW YORK', 'Ich war noch niemals in New York')).toBeNull();
    expect(ruleOf('Luther´s Küsterhaus Tafeley jeden 3. Mittwoch im Monat (außer Juli und Dezember)', 'Juli')).toBeNull();
  });

  it('nur ganze Wörter: „Julia“ ist nicht „Juli“', () => {
    expect(ruleOf('Julia - Ein Liederabend', 'Juli')).toBeUndefined();
  });

  it('Tribute, Cover und „meets“ sind Verweise, auch am Titelanfang', () => {
    const mention = (title: string, name: string) => findMentions(title, INDEX).find(x => x.artist.name === name);
    expect(mention('Bon Jovi Tribute Show - Bounce', 'Bon Jovi')).toMatchObject({ rule: null, rejected: 'reference' });
    expect(mention('BOB DYLAN MEETS RIO REISER', 'Bob Dylan')).toMatchObject({ rule: null, rejected: 'reference' });
    expect(ruleOf('Bounce - Bon Jovi Tributeband', 'Bon Jovi')).toBeNull();
    expect(ruleOf('The Right Thing - Bon Jovi Tribute', 'Bon Jovi')).toBeNull();
  });

  it('ein Double ist ein Verweis', () => {
    expect(ruleOf('Olaf Schubert Double Show', 'Olaf Schubert')).toBeNull();
  });

  it('der längste Name an einer Stelle gewinnt', () => {
    const found = findMentions('Glenn Miller Orchestra directed by Uli Plettendorff', INDEX).map(m => m.artist.name);
    expect(found).toEqual(['Glenn Miller Orchestra']);
    expect(ruleOf('Glenn Miller - Die Legende lebt', 'Glenn Miller')).toBe('lead');
  });

  it('wer selbst als Tribute-Programm auftritt, bleibt verknüpft', () => {
    expect(ruleOf('STAHLZEIT – RAMMSTEIN-Tribute-Show live in Leinefelde', 'Stahlzeit')).toBe('lead');
  });

  it('„Abend mit“ ist kein Verweis', () => {
    expect(ruleOf('Kabarett Abend mit Andy Borg', 'Andy Borg')).toBe('with');
  });
});

let n = 0;
const ev = (title: string, extra: Partial<LinkEvent> = {}): LinkEvent => {
  n += 1;
  return { id: `e${n}`, title, location_name: `Ort ${n}`, start_date: `2027-01-${String((n % 27) + 1).padStart(2, '0')}T19:00:00Z`, ...extra };
};
const names = (links: TitleLink[]) => links.map(l => l.artist_name).sort();

describe('planTitleLinks', () => {
  it('verknüpft Auftritte, lässt Erwähnungen liegen, je Event und Künstler eine Zeile', () => {
    const plan = planTitleLinks(VOCAB, [
      ev('Olaf Schubert - Jetzt oder Now'),
      ev('Domplatzkonzert mit ROLAND KAISER'),
      ev('Hubertus Rösch "Ein Abend über Bob Dylan"'),
      ev('Weihnachtsmarkt am Rathaus'),
    ]);
    expect(names(plan.links)).toEqual(['Olaf Schubert', 'Roland Kaiser']);
    expect(plan.links.find(l => l.artist_name === 'Roland Kaiser')).toMatchObject({ artist_id: '7', rule: 'with' });
    expect(plan.ambiguous).toEqual([]);
  });

  it('Allerweltsname: in mehr Titeln erwähnt als aufgetreten, dann gar nicht verknüpft', () => {
    const plan = planTitleLinks(VOCAB, [
      ev('Juli - Open Air'),
      ev('Sommernachtskino vom 22. Juli 2027 bis 8. August 2027'),
      ev('Hausacher LeseLenz 14.-22. Juli'),
      ev('Olaf Schubert'),
    ]);
    expect(names(plan.links)).toEqual(['Olaf Schubert']);
    expect(plan.ambiguous).toEqual([{ name: 'Juli', linked: 1, mentioned: 2 }]);
  });

  it('gezählt werden verschiedene Titel, nicht Termine', () => {
    const musical = Array.from({ length: 12 }, () => ev('Hello! Again? - Das Musical mit den Songs von Howard Carpendale'));
    const plan = planTitleLinks(VOCAB, [...musical, ev('Howard Carpendale - Open Air im Schlosspark Gedern'), ev('Howard Carpendale live')]);
    expect(names(plan.links)).toEqual(['Howard Carpendale', 'Howard Carpendale']);
    expect(plan.ambiguous).toEqual([]);
  });

  it('ein Name aus einem Wort bleibt schon bei Gleichstand draußen', () => {
    const plan = planTitleLinks(VOCAB, [ev('Terror'), ev('Gedenkfeier für die Opfer von Krieg und Terror')]);
    expect(plan.links).toEqual([]);
    expect(plan.ambiguous).toEqual([{ name: 'Terror', linked: 1, mentioned: 1 }]);
  });

  it('nennt der Feed den Künstler am Event, zählt der Titel als Auftritt und braucht keine Verknüpfung', () => {
    const lounge = ev('Zusatzticket => Seebühnen-Lounge 2027 - SANTIANO');
    const tour = ev('Santiano - 15 Jahre - Die große Jubiläumstour 2027');
    const dom = ev('Domplatzkonzert mit SANTIANO');
    const stadt = ev('Santiano - Open Air');
    const credited = new Set([pairKey(lounge.id, '20'), pairKey(tour.id, '20')]);
    const plan = planTitleLinks(VOCAB, [lounge, tour, dom, stadt], credited);
    expect(plan.links.map(l => l.event_id)).toEqual([stadt.id]);
    expect(plan.creditedByFeed).toBe(2);
    expect(plan.ambiguous).toEqual([]);
  });

  it('fünf Tage am selben Ort sind die Inszenierung eines Hauses, kein Gastspiel', () => {
    const house = Array.from({ length: 5 }, (_, i) => ev('Mord im Orientexpress', { location_name: 'Kleine Bühne, Altes Arresthaus', start_date: `2027-02-0${i + 1}T19:00:00Z` }));
    const guest = Array.from({ length: 4 }, (_, i) => ev('Olaf Schubert', { location_name: 'DIE WÜHLMÄUSE', start_date: `2027-02-0${i + 1}T19:00:00Z` }));
    const plan = planTitleLinks(VOCAB, [...house, ...guest, ev('Mord im Orientexpress', { location_name: 'Stadthalle Unna' })]);
    expect(plan.series).toEqual([{ name: 'Mord im Orientexpress', venue: 'Kleine Bühne, Altes Arresthaus', days: 5 }]);
    expect(plan.links.filter(l => l.artist_name === 'Mord im Orientexpress')).toHaveLength(1);
    expect(plan.links.filter(l => l.artist_name === 'Olaf Schubert')).toHaveLength(4);
  });

  it('mehrere Vorstellungen am selben Tag sind ein Tag', () => {
    const shows = ['T14:00:00Z', 'T19:00:00Z'].flatMap(t => ['05', '06', '07'].map(d => ev('Heavysaurus', { location_name: 'Stadthalle', start_date: `2027-03-${d}${t}` })));
    const plan = planTitleLinks(VOCAB, shows);
    expect(plan.series).toEqual([]);
    expect(plan.links).toHaveLength(6);
  });

  it('Verweise zählt der Plan mit', () => {
    const plan = planTitleLinks(VOCAB, [ev('Bon Jovi Tribute Show - Bounce')]);
    expect(plan.links).toEqual([]);
    expect(plan.references).toBe(1);
  });
});

describe('withRegister', () => {
  const vocabulary = buildVocabulary([...feed('1', 'Olaf Schubert'), { artist_id: 'h', artist_name: 'Burgtheater', artist_image: null, event: { title: 'Faust', location_name: 'Burgtheater', category: 'Kultur & Bühne', tags: ['theater'] } }]);
  const reg = (name: string, external_id: string, tribute = false) => ({ name_key: nameKey(name), name, external_id, tribute });

  it('Register-Künstler kommen mit Wikidata-ID und ohne Bild dazu', () => {
    const all = withRegister(vocabulary, [reg('Bernd Stelter', 'Q824293'), reg('Burak Çebi', 'Q5', true)]);
    expect(all.map(a => [a.id, a.name, a.image, a.tribute, a.verified ?? false])).toEqual([
      ['1', 'Olaf Schubert', null, false, false],
      ['wd:Q824293', 'Bernd Stelter', null, false, true],
      ['wd:Q5', 'Burak Çebi', null, true, true],
    ]);
  });

  it('der Feed gewinnt: was er selbst führt (auch als Haus), kommt nicht aus dem Register', () => {
    const all = withRegister(vocabulary, [reg('OLAF SCHUBERT', 'Q1'), reg('Burgtheater', 'Q2'), reg('Bernd Stelter', 'Q3'), reg('Bernd Stelter', 'Q4')]);
    expect(all.map(a => a.id)).toEqual(['1', 'wd:Q3']);
  });

  it('ein im Register bestätigter Künstler darf viele Abende am selben Ort spielen', () => {
    const all = withRegister(vocabulary, [reg('Jürgen von der Lippe', 'Q78766')]);
    const nights = Array.from({ length: 6 }, (_, i) => ev('Jürgen von der Lippe - Voll fett', { location_name: 'DIE WÜHLMÄUSE', start_date: `2027-04-0${i + 1}T18:00:00Z` }));
    const house = Array.from({ length: 6 }, (_, i) => ev('Olaf Schubert', { location_name: 'Waldbühne', start_date: `2027-04-0${i + 1}T18:00:00Z` }));
    const plan = planTitleLinks(all, [...nights, ...house]);
    expect(plan.links.filter(l => l.artist_id === 'wd:Q78766')).toHaveLength(6);
    expect(plan.series).toEqual([{ name: 'Olaf Schubert', venue: 'Waldbühne', days: 6 }]);
  });
});

describe('nameKey und refersToOthers', () => {
  it('der Schlüssel eines Namens ist seine Wortfolge', () => {
    expect(nameKey('Jürgen von der Lippe')).toBe('jurgen von der lippe');
    expect(nameKey('Simon & Jan')).toBe('simon und jan');
    expect(nameKey('ONKeL fISCH')).toBe('onkel fisch');
  });

  it('Verweiswörter im Titel', () => {
    expect(refersToOthers('Burak Çebi - Eine Hommage an Ludovico Einaudi')).toBe(true);
    expect(refersToOthers('Bernd Stelter – Sonne im Herzen, Blödsinn im Kopp')).toBe(false);
  });
});

describe('diffTitleLinks', () => {
  const link = (event_id: string, artist_id: string, artist_image: string | null = null): TitleLink =>
    ({ event_id, artist_id, artist_name: `A${artist_id}`, artist_image, rule: 'lead' });
  const titleRow = (event_id: string, artist_id: string, artist_image: string | null = null) =>
    ({ event_id, artist_id, source: TITLE_LINK_SOURCE, artist_name: `A${artist_id}`, artist_image });

  it('neue Verknüpfungen einfügen, unveränderte Titel-Zeilen in Ruhe lassen', () => {
    const d = diffTitleLinks([link('e1', '1'), link('e2', '1')], [titleRow('e1', '1')]);
    expect(d.insert.map(l => l.event_id)).toEqual(['e2']);
    expect(d.refresh).toEqual([]);
    expect(d.remove).toEqual([]);
  });

  it('führt der Feed Name oder Bild inzwischen anders, wird die Titel-Zeile nachgezogen', () => {
    const d = diffTitleLinks([link('e1', '1', 'https://img/neu.jpg')], [titleRow('e1', '1', 'https://img/alt.jpg')]);
    expect(d.insert).toEqual([]);
    expect(d.refresh.map(l => l.artist_image)).toEqual(['https://img/neu.jpg']);
  });

  it('fasst Feed-Zeilen nie an: kein Schreiben, kein Löschen', () => {
    const d = diffTitleLinks([link('e1', '1')], [
      { event_id: 'e1', artist_id: '1', source: 'eventim' },
      { event_id: 'e9', artist_id: '7', source: 'eventim' },
    ]);
    expect(d.insert).toEqual([]);
    expect(d.refresh).toEqual([]);
    expect(d.coveredByFeed).toBe(1);
    expect(d.remove).toEqual([]);
  });

  it('löscht Titel-Zeilen, die der Lauf nicht mehr findet', () => {
    const d = diffTitleLinks([link('e1', '1')], [titleRow('e1', '1'), titleRow('e2', '1')]);
    expect(d.remove).toEqual([{ event_id: 'e2', artist_id: '1' }]);
    expect(d.insert).toEqual([]);
  });

  it('dieselbe Verknüpfung zweimal im Soll ergibt eine Zeile', () => {
    expect(diffTitleLinks([link('e1', '1'), link('e1', '1')], []).insert).toHaveLength(1);
  });
});
