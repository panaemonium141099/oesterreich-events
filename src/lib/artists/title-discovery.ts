/**
 * Künstler aus den Veranstaltungstiteln entdecken (fn-34, Stufe 2 der
 * Künstler-Ausweitung auf lasstreffen.de). Pur, ohne I/O.
 *
 * Die Titel-Verknüpfung (title-link.ts) kennt nur Künstler des Eventim-Feeds,
 * und der ist österreichisch geprägt: wer nur in Deutschland tourt, fehlt.
 * Die DE-Titel nennen diese Künstler aber selbst, im Muster „Name, Trenner,
 * Programm“ („Bernd Stelter – Sonne im Herzen, Blödsinn im Kopp“). Dieser
 * Schritt findet solche Namen und prüft jeden gegen Wikidata; die
 * Bestätigten stehen in `artist_register` und gehören danach zum Vokabular
 * der Verknüpfung.
 *
 * Kandidat (`findCandidates`): der Titelanfang bis zum ersten Trenner, zwei
 * bis fünf Wörter, dem Feed unbekannt, und derselbe Anfang steht mit
 * demselben Programm in mindestens zwei Gemeinden. Das trennt Tourneen von
 * Allerweltstiteln: „St. Martin“, „Offenes Singen“ und „Tai Chi“ haben alle
 * einen passenden Wikidata-Eintrag (ein Komponist, ein Chor, eine Band),
 * aber kein gemeinsames Programm.
 *
 * Angenommen (`decide`) wird ein Kandidat, den Wikidata unter genau diesem
 * Namen als lebenden Menschen mit künstlerischem Beruf oder als Musik- oder
 * Comedy-Gruppe führt. Werke („Der Nussknacker“), Figuren („Pater Brown“),
 * Feiertage und Formate („Tag der offenen Tür“) haben Einträge anderer Art
 * und fallen weg; Verstorbene auch („Udo Jürgens – Das Konzert“ ist ein
 * Tribute-Abend). Eine Gruppe zählt nicht, wenn ihr Name auch ein Musikwerk
 * bezeichnet: „Carmina Burana - Carl Orff“ ist in den Kalendern die Kantate,
 * nicht die gleichnamige Band.
 *
 * Probelauf gegen Prod (14.12.2026): 478 Kandidaten, die ersten 400
 * nachgeschlagen, 150 angenommen (133 Menschen, 17 Gruppen). MASTERPLAN §3.19.
 */

import { isLeadLabel, nameKey, refersToOthers, titleWords, type TitleWord } from './title-link';

/** Dasselbe Programm in so vielen Gemeinden macht einen Titelanfang zum Kandidaten. */
export const MIN_SAME_PROGRAM_PLACES = 2;
const LEAD_MIN_WORDS = 2;
const LEAD_MAX_WORDS = 5;
const LEAD_MIN_LETTERS = 6;

/**
 * Der Titel nennt nach „mit“ oder „feat.“ einen Namen (zwei großgeschriebene
 * Wörter): „Comedyshow mit Tatjana Meissner“, „Das Konzert mit Alex Parker“.
 * „Nochmal Urlaub mit den Eltern“ und „Ich komm nicht mehr mit“ sind keine
 * Nennung.
 */
const CREDITS_SOMEONE = /(?:^|[\s„"“(])(?:[Mm]it|MIT|[Ff]eat\.?|FEAT\.?|[Ff]eaturing|[Ff]t\.?|[Bb]y|BY)\s+\p{Lu}[\p{L}'’.-]*\s+\p{Lu}/u;

/** Ein kommendes, sichtbares Event mit seiner Gemeinde (Kennziffer, sonst PLZ). */
export interface DiscoveryEvent {
  title: string | null;
  place: string | null;
}

export interface Candidate {
  /** Schlüssel des Namens (`nameKey`). */
  key: string;
  /** Häufigste Schreibweise in den Titeln. */
  display: string;
  /** Gemeinden mit diesem Titelanfang. */
  places: number;
  events: number;
  /** Größte Zahl von Gemeinden mit demselben Programm. */
  sameProgram: number;
  /** Mindestens die Hälfte der Titel trägt ein Verweiswort: Tribute-Programm. */
  tribute: boolean;
}

/** Titelanfang und das Titelstück danach; Vermerke vor dem Namen entfallen. */
export function leadAndProgram(title: string): { lead: string[]; program: string[]; labelled: boolean } | null {
  let words: TitleWord[] = titleWords(title);
  let labelled = false;
  for (;;) {
    const end = segmentEnd(words, 0);
    if (end >= words.length || !words.slice(0, end).every(x => isLeadLabel(x.w))) break;
    words = words.slice(end);
    labelled = true;
  }
  if (words.length === 0) return null;
  const cut = segmentEnd(words, 0);
  return {
    lead: words.slice(0, cut).map(x => x.w),
    program: words.slice(cut, segmentEnd(words, cut)).map(x => x.w),
    labelled,
  };
}

/** Index des ersten Worts nach `from`, vor dem ein Trenner steht (sonst das Titelende). */
function segmentEnd(words: readonly TitleWord[], from: number): number {
  for (let i = from + 1; i < words.length; i++) if (words[i].hard) return i;
  return words.length;
}

/** Schreibweise des Titelanfangs im Original, bis zum ersten Trenner. */
function rawLead(title: string): string {
  const m = title.match(/^(.*?)(?=\s*[:|/•·!?"„“”»«()[\]–—*@]|\s+-|-\s|$)/);
  return (m ? m[1] : title).trim();
}

/** „BERND STELTER“ wird „Bernd Stelter“; gemischte Schreibweisen bleiben („ONKeL fISCH“). */
export function tidyName(name: string): string {
  const letters = name.replace(/[^\p{L}]/gu, '');
  if (!letters || letters !== letters.toUpperCase() || letters === letters.toLowerCase()) return name;
  return name.toLowerCase().replace(/(^|[\s\-'’(.])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
}

/**
 * Bezug zu einem Feed-Namen: derselbe Name, der Anfang eines Feed-Namens
 * („Die Schlümpfe“ zu „Die Schlümpfe - Das Musical“) oder ein Feed-Name
 * aus mehreren Wörtern mit Zusatz („Max Raabe und Palast Orchester“).
 */
function knownToFeed(lead: readonly string[], feedNames: ReadonlySet<string>, feedPrefixes: ReadonlySet<string>): boolean {
  const key = lead.join(' ');
  if (feedNames.has(key) || feedPrefixes.has(key)) return true;
  for (let n = 2; n < lead.length; n++) if (feedNames.has(lead.slice(0, n).join(' '))) return true;
  return false;
}

/**
 * Kandidaten aus den Titeln: Titelanfänge, die mit demselben Programm in
 * mindestens `MIN_SAME_PROGRAM_PLACES` Gemeinden stehen. `feedNames` sind
 * die Schlüssel aller Namen des Feeds (`Vocabulary.feedNames`).
 */
export function findCandidates(events: readonly DiscoveryEvent[], feedNames: ReadonlySet<string>): Candidate[] {
  const feedPrefixes = new Set<string>();
  for (const name of feedNames) {
    const words = name.split(' ');
    for (let n = 1; n < words.length; n++) feedPrefixes.add(words.slice(0, n).join(' '));
  }

  const found = new Map<string, { spellings: Map<string, number>; places: Set<string>; programs: Map<string, Set<string>>; events: number; referring: number }>();
  for (const e of events) {
    const title = e.title ?? '';
    const place = (e.place ?? '').trim();
    if (!title || !place) continue;
    const parts = leadAndProgram(title);
    if (!parts) continue;
    const { lead, program } = parts;
    if (lead.length < LEAD_MIN_WORDS || lead.length > LEAD_MAX_WORDS) continue;
    if (lead.some(w => /\d/.test(w)) || lead.join('').length < LEAD_MIN_LETTERS) continue;
    if (knownToFeed(lead, feedNames, feedPrefixes)) continue;

    const key = lead.join(' ');
    let c = found.get(key);
    if (!c) {
      c = { spellings: new Map(), places: new Set(), programs: new Map(), events: 0, referring: 0 };
      found.set(key, c);
    }
    c.events += 1;
    c.places.add(place);
    if (refersToOthers(title)) c.referring += 1;
    // Nennt der Titel selbst jemanden („Generation Sex! - Comedyshow mit
    // Tatjana Meissner“), ist der Titelanfang der Name der Show, nicht der
    // Auftretende: kein Beleg.
    if (program.length > 0 && !CREDITS_SOMEONE.test(title)) {
      const p = program.join(' ');
      const set = c.programs.get(p) ?? new Set<string>();
      set.add(place);
      c.programs.set(p, set);
    }
    // Schreibweise nur, wenn sie denselben Schlüssel ergibt (kein Vermerk davor).
    if (!parts.labelled) {
      const spelling = rawLead(title);
      if (nameKey(spelling) === key) c.spellings.set(spelling, (c.spellings.get(spelling) ?? 0) + 1);
    }
  }

  const out: Candidate[] = [];
  for (const [key, c] of found) {
    const sameProgram = Math.max(0, ...[...c.programs.values()].map(s => s.size));
    if (sameProgram < MIN_SAME_PROGRAM_PLACES) continue;
    const spelling = [...c.spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))[0]?.[0];
    if (!spelling) continue;
    out.push({ key, display: spelling, places: c.places.size, events: c.events, sameProgram, tribute: c.referring * 2 >= c.events });
  }
  return out.sort((a, b) => b.places - a.places || a.key.localeCompare(b.key));
}

// ── Register (Wikidata) ────────────────────────────────────────────────────

/** Berufe unterhalb von „Künstler“ machen einen Menschen zum Auftretenden. */
export const ARTIST_OCCUPATION_ROOT = 'Q483501';
/** Musikgruppe, Comedy-Gruppe, Duo (jeweils samt Unterklassen). */
export const GROUP_ROOTS = ['Q215380', 'Q19314966', 'Q10648343'] as const;
/** „Musikalisches Werk / Komposition“: heißt eine Gruppe wie ein solches Werk, meint der Titel das Werk. */
export const MUSICAL_WORK_ROOT = 'Q105543609';

/** Schreibweisen, unter denen ein Kandidat im Register gesucht wird. */
export function searchVariants(candidate: Pick<Candidate, 'display'>): string[] {
  return [...new Set([candidate.display, tidyName(candidate.display)])];
}

const sparqlString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;

/**
 * Eine Abfrage für viele Namen: Einträge, die genau so heißen (Label oder
 * Alias, deutsch oder englisch) und ein lebender Mensch mit künstlerischem
 * Beruf oder eine Gruppe sind (keine Gruppe, deren Name auch ein Musikwerk
 * bezeichnet). Die Typprüfung läuft im Register, nicht hier.
 */
export function buildRegisterQuery(names: readonly string[]): string {
  const values = names.flatMap(n => [`${sparqlString(n)}@de`, `${sparqlString(n)}@en`]).join(' ');
  const roots = GROUP_ROOTS.map(q => `wd:${q}`).join(' ');
  return `SELECT ?name ?item ?label ?kind WHERE {
  VALUES ?name { ${values} }
  { ?item rdfs:label ?name } UNION { ?item skos:altLabel ?name }
  {
    ?item wdt:P31 wd:Q5 .
    FILTER NOT EXISTS { ?item wdt:P570 ?died }
    FILTER EXISTS { ?item wdt:P106/wdt:P279* wd:${ARTIST_OCCUPATION_ROOT} }
    BIND("person" AS ?kind)
  } UNION {
    VALUES ?root { ${roots} }
    ?item wdt:P31/wdt:P279* ?root .
    FILTER NOT EXISTS { ?work rdfs:label ?name . ?work wdt:P31/wdt:P279* wd:${MUSICAL_WORK_ROOT} }
    BIND("group" AS ?kind)
  }
  OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "de") }
}`;
}

export interface RegisterMatch {
  /** Die gesuchte Schreibweise. */
  name: string;
  /** Wikidata-ID (Q…). */
  id: string;
  kind: 'person' | 'group';
  /** Deutsches Label des Eintrags. */
  label: string | null;
}

interface SparqlBinding { [k: string]: { value: string } | undefined }

/** Antwort des Query Service in Treffer; unbekannte Formen werden übergangen. */
export function parseRegisterResult(json: unknown): RegisterMatch[] {
  const bindings = (json as { results?: { bindings?: SparqlBinding[] } })?.results?.bindings;
  if (!Array.isArray(bindings)) throw new Error('Register: Antwort ohne results.bindings');
  const out: RegisterMatch[] = [];
  const seen = new Set<string>();
  for (const b of bindings) {
    const name = b.name?.value;
    const id = b.item?.value.split('/').pop();
    const kind = b.kind?.value;
    if (!name || !id || !/^Q\d+$/.test(id) || (kind !== 'person' && kind !== 'group')) continue;
    const key = `${name}\u0000${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, id, kind, label: b.label?.value ?? null });
  }
  return out;
}

export interface RegisterDecision {
  name_key: string;
  name: string;
  status: 'accepted' | 'rejected';
  external_id: string | null;
  kind: 'person' | 'group' | null;
  tribute: boolean;
  /** Nur bei Ablehnung. */
  reason: 'no_entry' | null;
  places: number;
}

/**
 * Entscheidung für einen Kandidaten aus den Treffern seiner Schreibweisen.
 * Mehrere Einträge gleichen Namens (drei „Rüdiger Hoffmann“) sind kein
 * Hindernis: das Verzeichnis führt den Namen, nicht die Person. Gewählt wird
 * der Eintrag, dessen Label dem Namen entspricht, dann der mit der kleinsten
 * ID (der ältere, meist bekanntere Eintrag).
 */
export function decide(candidate: Candidate, matches: readonly RegisterMatch[]): RegisterDecision {
  const variants = new Set(searchVariants(candidate));
  const mine = matches.filter(m => variants.has(m.name));
  const base = { name_key: candidate.key, tribute: candidate.tribute, places: candidate.places };
  if (mine.length === 0) {
    return { ...base, name: tidyName(candidate.display), status: 'rejected', external_id: null, kind: null, reason: 'no_entry' };
  }
  const num = (m: RegisterMatch) => Number(m.id.slice(1));
  const labelled = (m: RegisterMatch) => (m.label !== null && nameKey(m.label) === candidate.key ? 0 : 1);
  const best = [...mine].sort((a, b) => labelled(a) - labelled(b) || num(a) - num(b))[0];
  // Bühnennamen stehen als Alias am Eintrag („Ausbilder Schmidt“ bei Holger
  // Müller): dann zählt die Schreibweise der Titel.
  const name = labelled(best) === 0 ? best.label! : tidyName(candidate.display);
  return { ...base, name, status: 'accepted', external_id: best.id, kind: best.kind, reason: null };
}

// ── Abgleich mit dem Bestand ───────────────────────────────────────────────

/** Zeile von `artist_register`, soweit die Entdeckung sie braucht. */
export interface RegisterRow {
  name_key: string;
  status: string;
  reason: string | null;
  checked_at: string;
}

/** Abgelehnte Namen ohne Eintrag fragt der Lauf frühestens nach so vielen Tagen erneut. */
export const RECHECK_DAYS = 30;

/**
 * Kandidaten, die nachgeschlagen werden: neue, und abgelehnte ohne Eintrag
 * nach `RECHECK_DAYS` (Wikidata wächst). Angenommene und von Hand
 * abgelehnte (`reason = 'manual'`) bleiben, wie sie sind.
 */
export function toLookUp(candidates: readonly Candidate[], rows: readonly RegisterRow[], now: Date, limit: number): Candidate[] {
  const byKey = new Map(rows.map(r => [r.name_key, r]));
  const cutoff = now.getTime() - RECHECK_DAYS * 24 * 60 * 60 * 1000;
  return candidates
    .filter(c => {
      const row = byKey.get(c.key);
      if (!row) return true;
      return row.status === 'rejected' && row.reason === 'no_entry' && new Date(row.checked_at).getTime() < cutoff;
    })
    .slice(0, Math.max(0, limit));
}
