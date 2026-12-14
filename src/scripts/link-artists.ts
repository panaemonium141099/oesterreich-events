/**
 * Künstler über den Veranstaltungstitel verknüpfen (fn-33). Regeln und
 * Begründung: src/lib/artists/title-link.ts.
 *
 * Der Eventim-Feed deckt Deutschland nur dünn ab (Prod 14.12.2026: 7.593 von
 * 195.489 kommenden sichtbaren Events), die Gemeinde-Kalender und Eventfrog
 * nennen dieselben Künstler aber im Titel. Der Schritt sucht die Künstler des
 * Feeds in den Titeln der kommenden sichtbaren Events eines Landes und hält
 * `event_artists` mit `source = 'title'` auf dem Sollstand: neue Fundstellen
 * einfügen, Name und Bild nachziehen, nicht mehr gefundene löschen.
 * Feed-Zeilen (`source = 'eventim'`) fasst er nie an.
 *
 * Davor die Entdeckung (fn-34, src/lib/artists/title-discovery.ts): der
 * Feed ist österreichisch geprägt, wer nur in Deutschland tourt, fehlt ihm.
 * Titelanfänge, die mit demselben Programm in mindestens zwei Gemeinden
 * stehen, schlägt der Lauf bei Wikidata nach; als lebender Künstler oder als
 * Gruppe bestätigte Namen stehen in `artist_register` und gehören danach
 * zum Vokabular (`artist_id = 'wd:<Q-ID>'`). Antwortet das Register nicht,
 * verknüpft der Lauf mit dem Bestand und endet rot.
 *
 * Läuft in der Nachbearbeitung nach dem Dedup (sichtbar ist dann, was
 * sichtbar bleibt), nur im DE-Lauf (`DE_ONLY_STEPS`). Sicherheitsventil: zu
 * viele neue oder entfernte Verknüpfungen → nichts schreiben, Schritt rot;
 * zu viele neu angenommene Künstler → Register nicht schreiben, Schritt rot.
 *
 *   npm run link:artists -- --country DE --dry-run --report r.json
 *   npm run link:artists -- --country DE --max-new 6000
 *   npm run link:artists -- --country DE --skip-discovery
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { forEachPage, forEachPageById, POSTGREST_MAX_ROWS } from '../lib/db/fetch-all';
import {
  buildVocabulary,
  diffTitleLinks,
  pairKey,
  planTitleLinks,
  TITLE_LINK_SOURCE,
  withRegister,
  type ExistingArtistRow,
  type FeedArtistRow,
  type LinkEvent,
  type RegisterArtist,
  type TitleLink,
} from '../lib/artists/title-link';
import { decide, findCandidates, toLookUp, type Candidate, type RegisterDecision, type RegisterRow } from '../lib/artists/title-discovery';
import { lookupRegister } from '../lib/artists/wikidata-register';
import { viennaDayBoundsUtc } from '../lib/pipeline/dedup-evidence';
import { viennaToday } from '../lib/utils/event-time';
import { reportStepReason } from '../lib/pipeline/step-reason';
import { forCountry, inRunCountry, pipelineCountry, runsTitleLinking } from '../lib/pipeline/pipeline-country';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const SKIP_DISCOVERY = args.includes('--skip-discovery');
/** Argument, sonst Umgebungsvariable (Freigabe per workflow_dispatch), sonst Standard. */
function numArg(name: string, fallback: number, envName: string): number {
  const i = args.indexOf(name);
  const v = i >= 0 ? Number(args[i + 1]) : NaN;
  if (Number.isFinite(v)) return v;
  const e = process.env[envName] ? Number(process.env[envName]) : NaN;
  return Number.isFinite(e) && e > 0 ? e : fallback;
}
const reportIdx = args.indexOf('--report');
const REPORT_PATH = (reportIdx >= 0 ? args[reportIdx + 1] : null) ?? process.env.ARTIST_LINKING_REPORT_PATH ?? null;
// Probelauf (Prod 14.12.2026): 1.107 neue Verknüpfungen. Eine normale
// Nacht bringt einen Bruchteil davon. Mehr heißt: eine Regel oder das
// Vokabular hat sich geändert, dann soll ein Mensch auf den Bericht schauen.
const LIMITS = {
  maxNew: numArg('--max-new', 3000, 'ARTIST_LINKING_MAX_NEW'),
  maxRemoved: numArg('--max-removed', 1500, 'ARTIST_LINKING_MAX_REMOVED'),
  // Entdeckung: erster Lauf (Prod 14.12.2026) 349 Kandidaten, 104 angenommen.
  maxLookups: numArg('--max-lookups', 400, 'ARTIST_REGISTER_MAX_LOOKUPS'),
  maxAccepted: numArg('--max-accepted', 300, 'ARTIST_REGISTER_MAX_ACCEPTED'),
};
// PostgREST trägt .in()-Listen im Query-String: höchstens 200 je Aufruf.
const CHUNK = 200;
const BATCH = 500;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
type OneOrMany<T> = T | T[] | null;
const one = <T>(v: OneOrMany<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

type FeedRow = Omit<FeedArtistRow, 'event'> & { event_id: string; event: OneOrMany<NonNullable<FeedArtistRow['event']>> };
type TitleRow = ExistingArtistRow & { event: OneOrMany<{ country: string | null; start_date: string }> };
type ScanEvent = LinkEvent & { gemeinde_key: string | null; postal_code: string | null };
type StoredRegisterRow = RegisterRow & { name: string; external_id: string | null; tribute: boolean; country: string };

interface Discovery {
  candidates: Candidate[];
  lookedUp: number;
  decisions: RegisterDecision[];
  /** Angenommene Künstler des Landes: Bestand plus die dieses Laufs. */
  artists: RegisterArtist[];
  /** Warum der Schritt am Ende rot wird (Register nicht erreichbar, Ventil). */
  failure: string | null;
  /** Entscheidungen, die geschrieben werden dürfen. */
  write: RegisterDecision[];
}

/**
 * Entdeckung: Kandidaten aus den Titeln, neue beim Register nachschlagen.
 * Wirft nicht bei einem Ausfall des Registers: die Verknüpfung läuft dann
 * mit dem Bestand, `failure` nennt den Grund.
 */
async function discover(events: readonly ScanEvent[], feedNames: ReadonlySet<string>, country: string, now: Date): Promise<Discovery> {
  const rows: StoredRegisterRow[] = [];
  await forEachPage<StoredRegisterRow>(
    (from, to) => supabase
      .from('artist_register')
      .select('name_key, name, status, reason, checked_at, external_id, tribute, country')
      .eq('country', country)
      .order('name_key')
      .range(from, to) as unknown as Page<StoredRegisterRow>,
    (page) => { rows.push(...page); },
    { label: 'link-artists: Register' },
  );
  const stored: RegisterArtist[] = rows
    .filter(r => r.status === 'accepted' && r.external_id)
    .map(r => ({ name_key: r.name_key, name: r.name, external_id: r.external_id!, tribute: r.tribute }));
  const result: Discovery = { candidates: [], lookedUp: 0, decisions: [], artists: stored, failure: null, write: [] };
  if (SKIP_DISCOVERY) return result;

  result.candidates = findCandidates(
    events.map(e => ({ title: e.title, place: e.gemeinde_key || e.postal_code })),
    feedNames,
  );
  const todo = toLookUp(result.candidates, rows, now, LIMITS.maxLookups);
  result.lookedUp = todo.length;
  if (todo.length === 0) return result;

  try {
    const matches = await lookupRegister(todo, {
      userAgent: process.env.ARTIST_REGISTER_USER_AGENT || undefined,
      log: (msg) => console.warn(`[link-artists] ${msg}`),
    });
    result.decisions = todo.map(c => decide(c, matches));
  } catch (err) {
    result.failure = `Register nicht erreichbar, mit dem Bestand verknüpft: ${err instanceof Error ? err.message : String(err)}`;
    return result;
  }

  const accepted = result.decisions.filter(d => d.status === 'accepted');
  if (accepted.length > LIMITS.maxAccepted) {
    result.failure = `Sicherheitsventil, Register nicht geschrieben: ${accepted.length} neu angenommene Künstler > ${LIMITS.maxAccepted}`;
    return result;
  }
  result.write = result.decisions;
  result.artists = [
    ...stored,
    ...accepted.map(d => ({ name_key: d.name_key, name: d.name, external_id: d.external_id!, tribute: d.tribute })),
  ];
  return result;
}

async function main() {
  const country = pipelineCountry();
  if (!runsTitleLinking(country)) {
    console.error('[link-artists] Die Titel-Verknüpfung läuft nur für Deutschland: --country DE angeben.');
    process.exit(1);
  }
  const now = new Date();
  const fromIso = viennaDayBoundsUtc(viennaToday(now))[0];
  const from = new Date(fromIso);

  // 1. Vokabular: alle Feed-Zeilen (jedes Land, auch vergangene Termine).
  //    Ihre Paare aus Event und Künstler braucht der Plan als „schon genannt“.
  const feedRows: FeedArtistRow[] = [];
  const credited = new Set<string>();
  await forEachPage<FeedRow>(
    (from, to) => supabase
      .from('event_artists')
      .select('event_id, artist_id, artist_name, artist_image, event:events!inner(title, location_name, category, tags)')
      .neq('source', TITLE_LINK_SOURCE)
      .order('event_id')
      .order('artist_id')
      .range(from, to) as unknown as Page<FeedRow>,
    (page) => {
      for (const r of page) {
        credited.add(pairKey(r.event_id, r.artist_id));
        feedRows.push({ artist_id: r.artist_id, artist_name: r.artist_name, artist_image: r.artist_image, event: one(r.event) });
      }
    },
    { label: 'link-artists: Feed-Zeilen' },
  );
  const vocabulary = buildVocabulary(feedRows);

  // 2. Kommende sichtbare Events des Landes, nach id geblättert.
  const events: ScanEvent[] = [];
  await forEachPageById<ScanEvent>((afterId) => {
    const page = forCountry(supabase
      .from('events')
      .select('id, title, location_name, start_date, gemeinde_key, postal_code')
      .eq('publish_status', 'published')
      .gte('start_date', fromIso), country)
      .order('id')
      .limit(POSTGREST_MAX_ROWS);
    return (afterId ? page.gt('id', afterId) : page) as unknown as Page<ScanEvent>;
  }, (page) => { events.push(...page); }, { label: 'link-artists: Events' });

  // 2b. Entdeckung: weitere Künstler aus den Titeln, gegen das Register geprüft.
  const discovery = await discover(events, vocabulary.feedNames, country, now);
  const artists = withRegister(vocabulary, discovery.artists);

  // 3. Bestand: Titel-Zeilen an kommenden Events des Landes (auch an
  //    inzwischen unterdrückten: die sollen weg).
  const existing: ExistingArtistRow[] = [];
  await forEachPage<TitleRow>(
    (from, to) => supabase
      .from('event_artists')
      .select('event_id, artist_id, source, artist_name, artist_image, event:events!inner(country, start_date)')
      .eq('source', TITLE_LINK_SOURCE)
      .order('event_id')
      .order('artist_id')
      .range(from, to) as unknown as Page<TitleRow>,
    (page) => {
      for (const r of page) {
        const event = one(r.event);
        if (!event || !inRunCountry(event.country, country) || new Date(event.start_date) < from) continue;
        existing.push({ event_id: r.event_id, artist_id: r.artist_id, source: r.source, artist_name: r.artist_name, artist_image: r.artist_image });
      }
    },
    { label: 'link-artists: Bestand' },
  );

  const plan = planTitleLinks(artists, events, credited);
  const diff = diffTitleLinks(plan.links, existing);

  const byId = new Map(events.map(e => [e.id, e]));
  const perArtist = new Map<string, number>();
  for (const l of plan.links) perArtist.set(l.artist_name, (perArtist.get(l.artist_name) ?? 0) + 1);
  const top = [...perArtist].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  const ruleCount = (rule: TitleLink['rule']) => plan.links.filter(l => l.rule === rule).length;

  const newlyAccepted = discovery.write.filter(d => d.status === 'accepted');
  console.log(`[link-artists] Land ${country}: ${events.length} Events (ab ${fromIso}), ${artists.length} Künstler im Vokabular (${vocabulary.artists.length} aus dem Feed, ${artists.length - vocabulary.artists.length} aus dem Register)`);
  console.log(`  Feed: ${feedRows.length} Zeilen, ${vocabulary.houses} Häuser und Reihen draußen, ${vocabulary.unusable} Namen zu kurz`);
  console.log(SKIP_DISCOVERY
    ? '  Entdeckung: übersprungen'
    : `  Entdeckung: ${discovery.candidates.length} Kandidaten, ${discovery.lookedUp} nachgeschlagen, ${newlyAccepted.length} angenommen, ${discovery.write.length - newlyAccepted.length} ohne Eintrag`);
  if (discovery.failure) console.error(`[link-artists] ${discovery.failure}`);
  for (const d of newlyAccepted.slice(0, 15)) console.log(`    angenommen ${d.name} (${d.kind}, ${d.external_id}, ${d.places} Gemeinden)`);
  console.log(`  Soll: ${plan.links.length} Verknüpfungen für ${perArtist.size} Künstler (Titelanfang ${ruleCount('lead')}, letztes Titelstück ${ruleCount('segment')}, „mit“ ${ruleCount('with')})`);
  console.log(`  Nicht verknüpft: ${plan.creditedByFeed} nennt der Feed selbst, ${plan.references} Verweise (Tribute, Cover), ${plan.ambiguous.length} Allerweltsnamen, ${plan.series.length} Reihen am selben Ort`);
  console.log(`  Bestand: ${existing.length} Titel-Zeilen | neu ${diff.insert.length} | nachziehen ${diff.refresh.length} | entfernen ${diff.remove.length}`);
  console.log(`  Grenzen: ${LIMITS.maxNew} neue, ${LIMITS.maxRemoved} entfernte`);
  for (const [name, count] of top.slice(0, 15)) console.log(`    ${String(count).padStart(4)}  ${name}`);
  for (const l of diff.insert.slice(0, 15)) {
    const e = byId.get(l.event_id);
    console.log(`    neu ${e?.start_date.slice(0, 10)} ${l.artist_name} (${l.rule}): ${e?.title?.slice(0, 70)}`);
  }

  if (REPORT_PATH) {
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, JSON.stringify({
      at: now.toISOString(),
      country,
      limits: LIMITS,
      discovery: {
        skipped: SKIP_DISCOVERY,
        candidates: discovery.candidates.length,
        lookedUp: discovery.lookedUp,
        accepted: discovery.decisions.filter(d => d.status === 'accepted'),
        rejected: discovery.decisions.filter(d => d.status === 'rejected').map(d => d.name),
        failure: discovery.failure,
      },
      counts: {
        events: events.length,
        feedRows: feedRows.length,
        vocabulary: artists.length,
        vocabularyFeed: vocabulary.artists.length,
        houses: vocabulary.houses,
        unusable: vocabulary.unusable,
        links: plan.links.length,
        artists: perArtist.size,
        creditedByFeed: plan.creditedByFeed,
        references: plan.references,
        existing: existing.length,
        insert: diff.insert.length,
        refresh: diff.refresh.length,
        remove: diff.remove.length,
      },
      ambiguous: plan.ambiguous,
      series: plan.series,
      artists: top.map(([name, count]) => ({ name, count })),
      insert: diff.insert.map(l => ({ ...l, title: byId.get(l.event_id)?.title ?? null, start_date: byId.get(l.event_id)?.start_date ?? null })),
      remove: diff.remove,
    }, null, 2));
    console.log(`  Bericht: ${REPORT_PATH}`);
  }

  const over: string[] = [];
  if (diff.insert.length > LIMITS.maxNew) over.push(`${diff.insert.length} neue Verknüpfungen > ${LIMITS.maxNew}`);
  if (diff.remove.length > LIMITS.maxRemoved) over.push(`${diff.remove.length} entfernte Verknüpfungen > ${LIMITS.maxRemoved}`);
  if (over.length > 0) {
    const reason = `Sicherheitsventil, nicht geschrieben: ${over.join(', ')}`;
    console.error(`[link-artists] ${reason}`);
    if (DRY_RUN) return;
    reportStepReason(reason);
    process.exit(1);
  }
  if (DRY_RUN) {
    console.log('[link-artists] Dry-Run, nichts geschrieben.');
    return;
  }

  const updatedAt = now.toISOString();

  // Register zuerst: die Verknüpfungen unten führen dessen IDs.
  for (let i = 0; i < discovery.write.length; i += BATCH) {
    const batch = discovery.write.slice(i, i + BATCH).map(d => ({
      name_key: d.name_key,
      name: d.name,
      status: d.status,
      register: 'wikidata',
      external_id: d.external_id,
      kind: d.kind,
      tribute: d.tribute,
      reason: d.reason,
      places: d.places,
      country,
      checked_at: updatedAt,
    }));
    const { error } = await supabase.from('artist_register').upsert(batch, { onConflict: 'name_key' });
    if (error) throw new Error(`Register schreiben ab ${i}: ${error.message}`);
  }
  if (discovery.write.length > 0) console.log(`[link-artists] Register: ${discovery.write.length} Namen geschrieben`);

  const row = (l: TitleLink) => ({
    event_id: l.event_id,
    artist_id: l.artist_id,
    artist_name: l.artist_name,
    artist_image: l.artist_image,
    evo_link: null,
    source: TITLE_LINK_SOURCE,
    updated_at: updatedAt,
  });

  // Einfügen ohne Überschreiben: führt der Feed das Paar inzwischen selbst
  // (Import zwischen Lesen und Schreiben), bleibt seine Zeile stehen.
  let inserted = 0;
  for (let i = 0; i < diff.insert.length; i += BATCH) {
    const batch = diff.insert.slice(i, i + BATCH).map(row);
    const { error } = await supabase
      .from('event_artists')
      .upsert(batch, { onConflict: 'event_id,artist_id', ignoreDuplicates: true });
    if (error) throw new Error(`Einfügen ab ${i}: ${error.message}`);
    inserted += batch.length;
  }

  let refreshed = 0;
  for (const l of diff.refresh) {
    const { error } = await supabase
      .from('event_artists')
      .update({ artist_name: l.artist_name, artist_image: l.artist_image, updated_at: updatedAt })
      .eq('event_id', l.event_id)
      .eq('artist_id', l.artist_id)
      .eq('source', TITLE_LINK_SOURCE);
    if (error) throw new Error(`Nachziehen ${l.event_id}/${l.artist_id}: ${error.message}`);
    refreshed += 1;
  }

  const removeByEvent = new Map<string, string[]>();
  for (const r of diff.remove) removeByEvent.set(r.event_id, [...(removeByEvent.get(r.event_id) ?? []), r.artist_id]);
  let removed = 0;
  for (const [eventId, artistIds] of removeByEvent) {
    for (let i = 0; i < artistIds.length; i += CHUNK) {
      const chunk = artistIds.slice(i, i + CHUNK);
      const { error } = await supabase
        .from('event_artists')
        .delete()
        .eq('event_id', eventId)
        .eq('source', TITLE_LINK_SOURCE)
        .in('artist_id', chunk);
      if (error) throw new Error(`Entfernen für Event ${eventId}: ${error.message}`);
      removed += chunk.length;
    }
  }
  console.log(`[link-artists] geschrieben: ${inserted} neu, ${refreshed} nachgezogen, ${removed} entfernt`);

  // Die Verknüpfung steht; der Ausfall des Registers macht den Schritt trotzdem rot.
  if (discovery.failure) {
    reportStepReason(discovery.failure);
    process.exit(1);
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[link-artists] Fehler:', message);
  reportStepReason(message);
  process.exit(1);
});
