/**
 * Künstler über den Veranstaltungstitel verknüpfen (2026-12). Pur, ohne I/O.
 *
 * Der Künstler-Tab liest `event_artists`, und die füllt nur der Eventim-Feed.
 * In Österreich deckt der Feed das Land ab, in Deutschland nicht (Prod
 * 14.12.2026: 7.593 von 195.489 kommenden sichtbaren Events, 186 Künstler im
 * 90-Tage-Fenster gegen 659 in Österreich). Die Gemeinde-Kalender und
 * Eventfrog nennen dieselben Künstler aber im Titel („Olaf Schubert - Jetzt
 * oder Now“). Dieser Schritt sucht die Künstler des Feeds in den Titeln und
 * schreibt die Fundstellen als Zeilen mit `source = 'title'` nach
 * `event_artists`; Wand, Künstlerseiten und Kacheln lesen sie wie Feed-Zeilen.
 *
 * Wer gesucht wird (`buildVocabulary`): jeder Feed-Künstler, der kein Haus
 * und keine Reihe ist (gleiche Regel wie das Verzeichnis, `isHouseOrSeries`).
 * Namen, die Nutzer beim Folgen eintippen, gehören nicht dazu: aus ihnen
 * würden öffentliche Künstlerseiten.
 *
 * Wann ein Titel zählt (`findMentions`): der Name steht als ganze Wortfolge
 * im Titel und an einer Stelle, an der Titel den Auftretenden nennen:
 *   - `lead`: am Titelanfang (davor höchstens Vermerke wie „Ausverkauft“,
 *     „Zusatzshow“, „Konzert“). Ein Name aus einem Wort braucht danach eine
 *     Grenze („Heavysaurus - Mission Dino Power“), ein Name aus mehreren
 *     Wörtern nicht („Bülent Ceylan Diktatürk“).
 *   - `segment`: als letztes Titelstück nach einem Trenner („Kultur im Park -
 *     Joja Wendt“), nur Namen aus mehreren Wörtern. In der Titelmitte steht
 *     nach einem Trenner ebenso oft das Programm eines anderen („Bewie Bauer
 *     - Forever Young - Mit 50 in der 30er Zone“).
 *   - `with`: nach „mit“, „feat.“ oder „by“ am Ende eines Titelstücks
 *     („Domplatzkonzert mit Roland Kaiser“), nur Namen aus mehreren Wörtern.
 * Alles andere ist eine Erwähnung („Ein Abend über Bob Dylan“).
 *
 * Was trotzdem nicht zählt:
 *   - Verweise: Tribute, Cover, Hommage, „meets“, „Songs von“. Ausnahme sind
 *     Künstler, die selbst so auftreten (ihr Name oder mindestens die Hälfte
 *     ihrer Feed-Titel tragen das Wort: „Stahlzeit - Rammstein Tribute Show“).
 *   - Allerweltsnamen: steht ein Name in mehr verschiedenen Titeln als
 *     Erwähnung denn als Auftretender („Juli“, „Bilderbuch“, „Bob Dylan“),
 *     wird er in diesem Lauf gar nicht verknüpft; bei Namen aus einem Wort
 *     reicht dafür Gleichstand („Terror“, „Selig“). Gemessen an den Titeln des
 *     Laufs, keine Wortliste. Gezählt werden verschiedene Titel, nicht
 *     Termine: ein Musical „mit den Songs von Howard Carpendale“ mit 45
 *     Terminen ist eine Erwähnung, nicht 45. Nennt der Feed den Künstler am
 *     Event, zählt der Titel als Auftritt, egal wie er gebaut ist.
 *   - Reihen am selben Ort: fünf und mehr Tage am selben Veranstaltungsort
 *     sind die eigene Inszenierung eines Hauses („Fack Ju Göhte - Das
 *     Musical“ 14-mal auf einer Waldbühne), kein Gastspiel des Künstlers aus
 *     dem Feed. Für Künstler, die das Register als Mensch oder Gruppe
 *     bestätigt, gilt das nicht (Jürgen von der Lippe, 16 Abende in einem
 *     Berliner Haus).
 *
 * Das Vokabular wächst um das Register (`withRegister`, fn-34): Künstler,
 * die die Entdeckung in den Titeln findet und Wikidata bestätigt.
 *
 * Messung an Prod (14.12.2026) und Stichproben: docs/MASTERPLAN.md §3.19.
 * Neue Fehlerfälle als Test in `title-link.test.ts` ergänzen.
 */

import { stripDiacritics } from './normalize-name';
import { compactName, isHouseOrSeries, TITLE_LINK_SOURCE } from './directory';
import { toViennaDate } from '@/lib/utils/event-time';

/** Wert von `event_artists.source` für Zeilen dieses Schritts. */
export { TITLE_LINK_SOURCE };

/** Ein Wort des Titels; `hard` heißt: davor steht ein Trenner (Strich, Doppelpunkt, Klammer, Anführung). */
export interface TitleWord {
  w: string;
  hard: boolean;
}

/** Zeichen zwischen zwei Wörtern, die ein Titelstück beenden. */
const HARD_GAP = /[:|/•·!?"„“”»«()[\]–—*@]/;

function fold(raw: string): string {
  return stripDiacritics(raw.normalize('NFKC').toLowerCase()).replace(/ß/g, 'ss');
}

/**
 * Titel in Wörter: klein, ohne Diakritika, Apostroph im Wort entfällt
 * („Let’s“ wird „lets“), „&“, „+“ und „and“ werden „und“. Ein Bindestrich
 * trennt nur mit Leerraum daneben („Jan-Uwe“ bleibt ein Name, „Walz- „Der
 * böse Mann““ ist ein Trenner).
 */
export function titleWords(raw: string): TitleWord[] {
  const s = fold(raw ?? '').replace(/(?<=[a-z0-9])['’`´](?=[a-z0-9])/g, '');
  const out: TitleWord[] = [];
  const re = /[a-z0-9]+|[&+]/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const gap = s.slice(last, m.index);
    const hard = out.length > 0 && (HARD_GAP.test(gap) || (gap.includes('-') && gap !== '-'));
    const w = m[0] === '&' || m[0] === '+' || m[0] === 'and' ? 'und' : m[0];
    out.push({ w, hard });
    last = m.index + m[0].length;
  }
  return out;
}

/** Vermerke vor dem Namen, die nichts über den Auftretenden sagen. */
const LEAD_LABELS = new Set([
  'konzert', 'live', 'kabarett', 'comedy', 'lesung', 'show', 'musical', 'theater', 'premiere',
  'zusatzshow', 'zusatztermin', 'zusatzkonzert', 'zusatzvorstellung', 'nachholtermin', 'ersatztermin',
  'ausverkauft', 'ausgebucht', 'abgesagt', 'verlegt', 'verschoben', 'restkarten', 'neu', 'termin',
  'open', 'air', 'jahre', 'dr', 'prof',
]);

/** Zusätze nach dem Namen, die zum Auftritt gehören und kein Programm sind. */
const TAIL_FILLER = new Set([
  'live', 'tour', 'tournee', 'on', 'in', 'concert', 'konzert', 'solo', 'trio', 'duo', 'quartett', 'band', 'und',
  'unplugged', 'akustik', 'acoustic', 'open', 'air', 'special', 'show', 'premiere',
  'zusatzshow', 'zusatztermin', 'zusatzkonzert', 'ausverkauft', 'abgesagt', 'verlegt',
]);

const WITH_MARKERS = new Set(['mit', 'feat', 'featuring', 'ft', 'by']);

/** Verweis statt Auftritt: Tribute, Cover, Hommage, Double, „X meets Y“, „Songs von X“, „Ein Abend über X“. */
const REFERENCE = /\b(tribut\w*|hommage|cover\w*|revival|songbook|story|stories|meets|sings|singt|interpretiert|memoriam|parodie|doubles?|imitator\w*)\b|\b(musik|music|songs?|lieder|hits|melodien|werke|abend|erinnerung|geschichte) (von|of|uber|an)\b/;

const isNumber = (w: string) => /^\d+$/.test(w);

/** Vermerk oder Zahl vor dem Namen („Ausverkauft“, „20 Jahre“)? */
export function isLeadLabel(word: string): boolean {
  return LEAD_LABELS.has(word) || isNumber(word);
}

/** Trägt der Titel ein Verweiswort (Tribute, Cover, Hommage, „Songs von“)? */
export function refersToOthers(title: string): boolean {
  return REFERENCE.test(fold(title ?? ''));
}

/** Name als Wortfolge, wie `titleWords` sie liefert: der Schlüssel für den Abgleich. */
export function nameKey(name: string): string {
  return titleWords(name).map(x => x.w).join(' ');
}

/** Fünf Tage am selben Ort: Dauerangebot statt Gastspiel. */
export const SERIES_MIN_DAYS = 5;

// ── Vokabular ──────────────────────────────────────────────────────────────

/** Eine Feed-Zeile (`event_artists` mit `source = 'eventim'`) samt ihrem Event. */
export interface FeedArtistRow {
  artist_id: string;
  artist_name: string | null;
  artist_image: string | null;
  event: {
    title: string | null;
    location_name: string | null;
    category: string | null;
    tags: string[] | null;
  } | null;
}

export interface VocabArtist {
  id: string;
  name: string;
  image: string | null;
  /** Wörter des Namens, wie `titleWords` sie liefert. */
  words: string[];
  /** Tritt selbst als Tribute- oder Cover-Programm auf: Verweiswörter im Titel sind dann kein Ausschluss. */
  tribute: boolean;
  /**
   * Im Register als Mensch oder Gruppe bestätigt (title-discovery.ts): viele
   * Tage am selben Ort sind dann eine Gastspielreihe, keine Hausinszenierung.
   */
  verified?: boolean;
}

export interface Vocabulary {
  artists: VocabArtist[];
  /** Schlüssel (`nameKey`) aller Feed-Namen, auch der Häuser und der zu kurzen. */
  feedNames: Set<string>;
  /** Feed-Künstler, die als Haus oder Reihe draußen bleiben. */
  houses: number;
  /** Namen ohne suchbares Wort oder zu kurz. */
  unusable: number;
}

/** Ein Name aus einem Wort braucht mindestens so viele Zeichen („Pur“, „Lea“, „Jan“ bleiben draußen). */
const SINGLE_WORD_MIN = 4;
/** Auch ein Name aus mehreren Wörtern braucht etwas Substanz („Die 3“ bleibt draußen). */
const NAME_MIN_LETTERS = 6;

/**
 * Wer gesucht wird: Feed-Künstler ohne Häuser und Reihen. Je Name eine ID
 * (die mit den meisten Feed-Zeilen, dann die kleinere), damit ein Termin
 * nicht unter zwei IDs desselben Namens hängt.
 */
export function buildVocabulary(rows: readonly FeedArtistRow[]): Vocabulary {
  const byId = new Map<string, { name: string; image: string | null; rows: number; events: NonNullable<FeedArtistRow['event']>[] }>();
  for (const r of rows) {
    const name = (r.artist_name ?? '').trim();
    if (!r.artist_id || !name) continue;
    const image = r.artist_image?.trim() || null;
    let entry = byId.get(r.artist_id);
    if (!entry) {
      entry = { name, image, rows: 0, events: [] };
      byId.set(r.artist_id, entry);
    }
    entry.rows += 1;
    if (!entry.image && image) entry.image = image;
    if (r.event) entry.events.push(r.event);
  }

  let houses = 0;
  let unusable = 0;
  const feedNames = new Set<string>();
  const byName = new Map<string, VocabArtist & { rows: number }>();
  for (const [id, entry] of byId) {
    const words = titleWords(entry.name).map(x => x.w);
    if (words.length > 0) feedNames.add(words.join(' '));
    const letters = words.join('').length;
    if (words.length === 0 || letters < (words.length === 1 ? SINGLE_WORD_MIN : NAME_MIN_LETTERS) || words.every(isNumber)) {
      unusable += 1;
      continue;
    }
    const events = entry.events.map(e => ({ location_name: e.location_name, category: e.category, tags: e.tags }));
    if (isHouseOrSeries(entry.name, events)) {
      houses += 1;
      continue;
    }
    // Tribute-Programm: der Name sagt es, oder mindestens die Hälfte der
    // Feed-Titel. Ein einzelner Titel reicht nicht: der Feed nennt Howard
    // Carpendale auch am Musical „mit den Songs von Howard Carpendale“.
    const referring = entry.events.filter(e => REFERENCE.test(fold(e.title ?? ''))).length;
    const tribute = REFERENCE.test(fold(entry.name)) || (referring > 0 && referring * 2 >= entry.events.length);
    const artist = { id, name: entry.name, image: entry.image, words, tribute, rows: entry.rows };
    const key = words.join(' ');
    const prev = byName.get(key);
    if (!prev || artist.rows > prev.rows || (artist.rows === prev.rows && id.localeCompare(prev.id, 'en', { numeric: true }) < 0)) {
      byName.set(key, artist);
    }
  }
  const artists = [...byName.values()]
    .map(({ rows: _rows, ...a }) => a)
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  return { artists, feedNames, houses, unusable };
}

/** Ein angenommener Künstler aus dem Register (`artist_register`, title-discovery.ts). */
export interface RegisterArtist {
  /** Schlüssel des Namens (`nameKey`). */
  name_key: string;
  name: string;
  /** ID im Register, etwa die Wikidata-ID. */
  external_id: string;
  tribute: boolean;
}

/** Präfix der `artist_id` für Künstler aus Wikidata. */
export const REGISTER_ID_PREFIX = 'wd:';

/**
 * Vokabular aus Feed und Register. Der Feed gewinnt: führt er einen Namen
 * selbst (auch als Haus), kommt der Register-Künstler nicht dazu. Register-
 * Künstler tragen kein Bild.
 */
export function withRegister(vocabulary: Vocabulary, register: readonly RegisterArtist[]): VocabArtist[] {
  const out = [...vocabulary.artists];
  const seen = new Set(vocabulary.feedNames);
  for (const r of [...register].sort((a, b) => a.name_key.localeCompare(b.name_key))) {
    const words = r.name_key.split(' ').filter(Boolean);
    if (words.length === 0 || !r.external_id || seen.has(r.name_key)) continue;
    seen.add(r.name_key);
    out.push({ id: `${REGISTER_ID_PREFIX}${r.external_id}`, name: r.name, image: null, words, tribute: r.tribute, verified: true });
  }
  return out;
}

// ── Fundstellen im Titel ───────────────────────────────────────────────────

export type LinkRule = 'lead' | 'segment' | 'with';

export interface Mention {
  artist: VocabArtist;
  /** Regel, nach der der Titel den Künstler als Auftretenden nennt; null = bloße Erwähnung. */
  rule: LinkRule | null;
  /** Warum eine Fundstelle an passender Stelle trotzdem nicht zählt. */
  rejected?: 'reference';
}

export type ArtistIndex = Map<string, VocabArtist[]>;

/** Künstler nach dem ersten Wort ihres Namens. */
export function indexVocabulary(artists: readonly VocabArtist[]): ArtistIndex {
  const index: ArtistIndex = new Map();
  for (const a of artists) {
    const list = index.get(a.words[0]);
    if (list) list.push(a);
    else index.set(a.words[0], [a]);
  }
  return index;
}

/**
 * Endet das Titelstück nach Position `j`, höchstens gefolgt von Zusätzen wie
 * „live“ oder „Tour 2027“? Mit `toEnd` muss dort der ganze Titel enden.
 */
function tailEnds(words: readonly TitleWord[], j: number, toEnd = false): boolean {
  let q = j;
  while (q < words.length && (toEnd || !words[q].hard) && (TAIL_FILLER.has(words[q].w) || isNumber(words[q].w))) q += 1;
  return q === words.length || (!toEnd && words[q].hard);
}

/**
 * Alle Stellen, an denen ein Künstlername als ganze Wortfolge im Titel
 * steht, mit der Regel, nach der er dort als Auftretender gilt. Je Künstler
 * die beste Stelle (eine mit Regel vor einer bloßen Erwähnung).
 */
export function findMentions(title: string, index: ArtistIndex): Mention[] {
  const words = titleWords(title);
  const n = words.length;
  const best = new Map<string, Mention>();
  for (let i = 0; i < n; i++) {
    const candidates = index.get(words[i].w);
    if (!candidates) continue;
    // Der längste Name an dieser Stelle gewinnt: „Glenn Miller Orchestra“
    // ist nicht auch „Glenn Miller“.
    const matches = candidates.filter(a => i + a.words.length <= n && a.words.every((w, x) => words[i + x].w === w));
    const longest = Math.max(0, ...matches.map(a => a.words.length));
    for (const artist of matches) {
      const k = artist.words.length;
      if (k < longest) continue;

      const j = i + k;
      const multi = k >= 2;
      const atLead = i === 0 || words.slice(0, i).every(x => LEAD_LABELS.has(x.w) || isNumber(x.w));
      let rule: LinkRule | null = null;
      if (atLead && (multi || tailEnds(words, j))) rule = 'lead';
      else if (multi && words[i].hard && tailEnds(words, j, true)) rule = 'segment';
      else if (multi && i > 0 && WITH_MARKERS.has(words[i - 1].w) && tailEnds(words, j)) rule = 'with';

      let mention: Mention = { artist, rule };
      if (rule && !artist.tribute) {
        const rest = [...words.slice(0, i), { w: '|', hard: false }, ...words.slice(j)].map(x => x.w).join(' ');
        if (REFERENCE.test(rest)) mention = { artist, rule: null, rejected: 'reference' };
      }
      const prev = best.get(artist.id);
      if (!prev || (!prev.rule && mention.rule)) best.set(artist.id, mention);
    }
  }
  return [...best.values()];
}

// ── Plan ───────────────────────────────────────────────────────────────────

/** Ein kommendes, sichtbares Event des Laufs. */
export interface LinkEvent {
  id: string;
  title: string | null;
  location_name: string | null;
  start_date: string;
}

export interface TitleLink {
  event_id: string;
  artist_id: string;
  artist_name: string;
  artist_image: string | null;
  rule: LinkRule;
}

export interface AmbiguousName {
  name: string;
  /** Verschiedene Titel, die den Namen als Auftretenden nennen. */
  linked: number;
  /** Verschiedene Titel, die ihn nur erwähnen. */
  mentioned: number;
}

export interface TitleLinkPlan {
  links: TitleLink[];
  /** Namen, die in mehr Titeln erwähnt werden als auftreten: in diesem Lauf nicht verknüpft. */
  ambiguous: AmbiguousName[];
  /** Verknüpfungen, die als Reihe am selben Ort entfallen. */
  series: Array<{ name: string; venue: string; days: number }>;
  /** Fundstellen an passender Stelle, die als Verweis (Tribute, Cover) entfallen. */
  references: number;
  /** Fundstellen, an denen der Feed den Künstler schon selbst nennt. */
  creditedByFeed: number;
}

/** Schlüssel eines Paars aus Event und Künstler. */
export function pairKey(eventId: string, artistId: string): string {
  return `${eventId}\u0000${artistId}`;
}

/**
 * Sollzustand der Titel-Verknüpfungen für die Events eines Laufs. Rechnet
 * jedes Mal alle Events neu: ob ein Name ein Allerweltswort ist, zeigt erst
 * die Gesamtheit der Titel. `credited` sind die Paare, die der Feed schon
 * führt (`pairKey`): sie brauchen keine Verknüpfung und zählen als Auftritt.
 */
export function planTitleLinks(
  vocabulary: readonly VocabArtist[],
  events: readonly LinkEvent[],
  credited: ReadonlySet<string> = new Set(),
): TitleLinkPlan {
  const index = indexVocabulary(vocabulary);
  const titles = new Map<string, { artist: VocabArtist; linked: Set<string>; mentioned: Set<string> }>();
  const found: Array<{ event: LinkEvent; artist: VocabArtist; rule: LinkRule }> = [];
  let references = 0;
  let creditedByFeed = 0;

  for (const event of events) {
    const title = event.title ?? '';
    const mentions = findMentions(title, index);
    if (mentions.length === 0) continue;
    const titleKey = titleWords(title).map(x => x.w).join(' ');
    for (const m of mentions) {
      let t = titles.get(m.artist.id);
      if (!t) {
        t = { artist: m.artist, linked: new Set(), mentioned: new Set() };
        titles.set(m.artist.id, t);
      }
      if (credited.has(pairKey(event.id, m.artist.id))) {
        t.linked.add(titleKey);
        creditedByFeed += 1;
      } else if (m.rule) {
        t.linked.add(titleKey);
        found.push({ event, artist: m.artist, rule: m.rule });
      } else {
        t.mentioned.add(titleKey);
        if (m.rejected === 'reference') references += 1;
      }
    }
  }

  const ambiguousIds = new Set<string>();
  const ambiguous: AmbiguousName[] = [];
  for (const t of titles.values()) {
    // Ein Titel, der anderswo als Auftritt zählt, ist keine Erwähnung.
    const mentioned = [...t.mentioned].filter(k => !t.linked.has(k)).length;
    // Ein Name aus einem Wort ist oft auch ein gewöhnliches Wort („Selig“,
    // „Terror“, „Stomp“): er braucht mehr Auftritte als Erwähnungen, bei
    // Gleichstand bleibt er draußen.
    const tooCommon = t.artist.words.length === 1 ? mentioned >= t.linked.size : mentioned > t.linked.size;
    if (t.linked.size > 0 && mentioned > 0 && tooCommon) {
      ambiguousIds.add(t.artist.id);
      ambiguous.push({ name: t.artist.name, linked: t.linked.size, mentioned });
    }
  }
  ambiguous.sort((a, b) => b.mentioned - a.mentioned || a.name.localeCompare(b.name, 'de'));

  // Reihen am selben Ort: Tage je Künstler und Veranstaltungsort.
  const days = new Map<string, Set<string>>();
  const venueKey = (f: { event: LinkEvent; artist: VocabArtist }) => {
    const venue = compactName(f.event.location_name);
    return venue ? pairKey(f.artist.id, venue) : null;
  };
  for (const f of found) {
    if (ambiguousIds.has(f.artist.id) || f.artist.verified) continue;
    const key = venueKey(f);
    if (!key) continue;
    const set = days.get(key) ?? new Set<string>();
    set.add(toViennaDate(new Date(f.event.start_date)));
    days.set(key, set);
  }
  const seriesKeys = new Set<string>();
  const series: TitleLinkPlan['series'] = [];
  for (const [key, set] of days) {
    if (set.size < SERIES_MIN_DAYS) continue;
    seriesKeys.add(key);
    const sample = found.find(f => venueKey(f) === key)!;
    series.push({ name: sample.artist.name, venue: sample.event.location_name ?? '', days: set.size });
  }
  series.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'de'));

  const links: TitleLink[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    if (ambiguousIds.has(f.artist.id)) continue;
    const key = venueKey(f);
    if (key && seriesKeys.has(key)) continue;
    const pair = pairKey(f.event.id, f.artist.id);
    if (seen.has(pair)) continue;
    seen.add(pair);
    links.push({ event_id: f.event.id, artist_id: f.artist.id, artist_name: f.artist.name, artist_image: f.artist.image, rule: f.rule });
  }
  return { links, ambiguous, series, references, creditedByFeed };
}

// ── Abgleich mit dem Bestand ───────────────────────────────────────────────

/** Bestandszeile von `event_artists` für ein Event des Laufs. */
export interface ExistingArtistRow {
  event_id: string;
  artist_id: string;
  source: string;
  artist_name?: string | null;
  artist_image?: string | null;
}

export interface TitleLinkDiff {
  /** Neue Verknüpfungen. */
  insert: TitleLink[];
  /** Bestehende Titel-Zeilen, deren Name oder Bild der Feed inzwischen anders führt. */
  refresh: TitleLink[];
  /** Titel-Zeilen, die der Lauf nicht mehr findet. */
  remove: Array<{ event_id: string; artist_id: string }>;
  /** Soll-Zeilen, die der Feed schon selbst führt. */
  coveredByFeed: number;
}

/**
 * Soll gegen Bestand. Feed-Zeilen fasst der Schritt nie an: wo der Feed den
 * Künstler am Event schon nennt, entsteht keine Titel-Zeile, und gelöscht
 * werden nur Zeilen mit `source = 'title'`.
 */
export function diffTitleLinks(links: readonly TitleLink[], existing: readonly ExistingArtistRow[]): TitleLinkDiff {
  const key = (r: { event_id: string; artist_id: string }) => pairKey(r.event_id, r.artist_id);
  const feed = new Set<string>();
  const title = new Map<string, ExistingArtistRow>();
  for (const r of existing) {
    if (r.source === TITLE_LINK_SOURCE) title.set(key(r), r);
    else feed.add(key(r));
  }

  const wanted = new Set<string>();
  const insert: TitleLink[] = [];
  const refresh: TitleLink[] = [];
  let coveredByFeed = 0;
  for (const l of links) {
    const k = key(l);
    if (feed.has(k)) { coveredByFeed += 1; continue; }
    if (wanted.has(k)) continue;
    wanted.add(k);
    const have = title.get(k);
    if (!have) insert.push(l);
    else if ((have.artist_name ?? '') !== l.artist_name || (have.artist_image ?? null) !== l.artist_image) refresh.push(l);
  }
  const remove = [...title.values()]
    .filter(r => !wanted.has(key(r)))
    .map(r => ({ event_id: r.event_id, artist_id: r.artist_id }));
  return { insert, refresh, remove, coveredByFeed };
}
