import { NextRequest, NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { EventFilters } from '@/types/events';
import { POSTGREST_MAX_ROWS } from '@/lib/db/fetch-all';
import { resolveCategoryParam } from '@/lib/category-classifier/taxonomy';
import { computeStudentScore, isFreeEvent, MIN_STUDENT_SCORE } from '@/lib/utils/student-score';
import { SITE_COUNTRY } from '@/lib/site-country';
import { REGION_COLUMN } from '@/lib/site/region-filter';
import { splitRegionFromSearch } from '@/lib/search/region-in-search';
import { parseNear, radiusBbox, radiusOrClause } from '@/lib/geo/radius-filter';

// Edge-cached: s-maxage in der Response bestimmt die TTL pro URL.
// Route bleibt automatisch dynamic wegen request.nextUrl.searchParams.
// Pro Filter-Kombi (bundesland=wien, etc.) ein separater Cache-Key.

/** Lazy Supabase client — validates env vars at call time, not module load time */
function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

/** Default and maximum page sizes for cursor-based pagination */
const DEFAULT_PAGE_SIZE = 50;

/** Search hit cap: the ids travel as an id-IN list in the PostgREST URL. */
const SEARCH_MAX_IDS = 250;

/**
 * Synonym map: common German search terms → taxonomy-v3 category names.
 * Values must match the category strings stored in `events.category` exactly
 * — the taxonomy was migrated via 20260423_taxonomy_v3_combined.sql to the
 * 12 compound names ("Kultur & Bühne", "Märkte & Feste", "Essen & Trinken",
 * …). Before this fix the synonyms still pointed at the old flat names
 * (Kultur, Märkte, Feste & Brauchtum, Wein & Kulinarik, Nightlife, Familie,
 * Natur, Sport, Bildung, Gesundheit) so every `?search=konzert`-style
 * query matched zero events.
 */
const SEARCH_SYNONYMS: Record<string, string[]> = {
  festival: ['Musik', 'Märkte & Feste'],
  festivals: ['Musik', 'Märkte & Feste'],
  konzert: ['Musik'],
  konzerte: ['Musik'],
  rock: ['Musik'],
  metal: ['Musik'],
  jazz: ['Musik'],
  theater: ['Kultur & Bühne'],
  kunst: ['Kultur & Bühne'],
  ausstellung: ['Kultur & Bühne'],
  kino: ['Kultur & Bühne'],
  markt: ['Märkte & Feste'],
  märkte: ['Märkte & Feste'],
  flohmarkt: ['Märkte & Feste'],
  fest: ['Märkte & Feste'],
  feste: ['Märkte & Feste'],
  wein: ['Essen & Trinken'],
  kulinarik: ['Essen & Trinken'],
  essen: ['Essen & Trinken'],
  foodtruck: ['Essen & Trinken'],
  laufen: ['Sport & Bewegung'],
  rennen: ['Sport & Bewegung'],
  fußball: ['Sport & Bewegung'],
  schwimmen: ['Sport & Bewegung'],
  familie: ['Familie & Kinder'],
  kinder: ['Familie & Kinder'],
  wandern: ['Natur & Abenteuer'],
  natur: ['Natur & Abenteuer'],
  outdoor: ['Natur & Abenteuer'],
  nightlife: ['Nightlife & Party'],
  club: ['Nightlife & Party'],
  party: ['Nightlife & Party'],
  vortrag: ['Wissen & Karriere'],
  seminar: ['Wissen & Karriere'],
  karriere: ['Wissen & Karriere'],
  business: ['Wissen & Karriere'],
  yoga: ['Wellness & Spiritualität'],
  gesundheit: ['Wellness & Spiritualität'],
  wellness: ['Wellness & Spiritualität'],
  meditation: ['Wellness & Spiritualität'],
  community: ['Community & Freizeit'],
};
// PostgREST liefert höchstens POSTGREST_MAX_ROWS Zeilen. Die Seite holt eine
// Zeile mehr, um hasMore zu erkennen; also höchstens MAX_ROWS - 1 zusagen.
// Früher 10000: die Antwort kam still mit 1000 Zeilen, hasMore=false, ohne
// Cursor, und Liste/Karte endeten nach 1000 Events (Befund 2026-09-24).
const MAX_PAGE_SIZE = POSTGREST_MAX_ROWS - 1;

/** Compute a relevance score combining quality and recency (0-100). */
function computeRelevance(event: Record<string, unknown>, nowMs: number): number {
  const qualityScore = typeof event.event_score === 'number' ? event.event_score : 0;

  // Recency: how soon the event starts (0-7 days: 1.0, 7-30: 0.7, 30+: 0.4)
  let recency = 0.4;
  const startDate = event.start_date;
  if (typeof startDate === 'string') {
    const daysUntil = (new Date(startDate).getTime() - nowMs) / 86_400_000;
    if (daysUntil <= 7) recency = 1.0;
    else if (daysUntil <= 30) recency = 0.7;
  }

  // Weighted combination: quality * 0.7 + recency * 0.3 (scaled to 100)
  return qualityScore * 0.7 + recency * 100 * 0.3;
}

export async function GET(request: NextRequest) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Service unavailable', code: 'ENV_MISSING' },
      { status: 503 }
    );
  }

  const searchParams = request.nextUrl.searchParams;

  const filters: EventFilters = {};

  // Single + multi parsers — multi takes precedence when both are sent.
  // Comma-separated values are the URL convention (matches tags, audience, …).
  const bundesland = searchParams.get('bundesland');
  if (bundesland) filters.bundesland = bundesland;
  const bundeslands = searchParams.get('bundeslands');
  if (bundeslands) filters.bundeslands = bundeslands.split(',').map(s => s.trim()).filter(Boolean);

  const district = searchParams.get('district');
  if (district) filters.district = district;
  const districts = searchParams.get('districts');
  if (districts) filters.districts = districts.split(',').map(s => s.trim()).filter(Boolean);

  // Kategorien auf die Taxonomie abbilden (?category=music → Musik).
  // Unbekannte Werte bleiben unverändert und liefern wie bisher 0 Treffer.
  const category = searchParams.get('category');
  if (category) filters.category = resolveCategoryParam(category) ?? category;
  const categories = searchParams.get('categories');
  if (categories) filters.categories = categories.split(',').map(s => s.trim()).filter(Boolean).map(c => resolveCategoryParam(c) ?? c);

  const tags = searchParams.get('tags');
  if (tags) filters.tags = tags.split(',').map(t => t.trim()).filter(Boolean);

  const dateFrom = searchParams.get('dateFrom');
  if (dateFrom) filters.dateFrom = dateFrom;

  const dateTo = searchParams.get('dateTo');
  if (dateTo) filters.dateTo = dateTo;

  const priceMin = searchParams.get('priceMin');
  if (priceMin) filters.priceMin = parseFloat(priceMin);

  const priceMax = searchParams.get('priceMax');
  if (priceMax) filters.priceMax = parseFloat(priceMax);

  // Nennt die Suche eine Region („Steiermark", „konzert steiermark"), wird
  // daraus der Regionsfilter; nur der Rest bleibt Suchtext. Sonst fände die
  // Textsuche nur Events, die das Wort im Titel oder in der Adresse tragen.
  const search = searchParams.get('search');
  const regionInSearch = search ? splitRegionFromSearch(search) : { regionId: null, rest: '' };
  const searchRegionId = regionInSearch.regionId;
  if (search) {
    const text = searchRegionId ? regionInSearch.rest : search;
    if (text) filters.search = text;
  }

  // Place-scope filter — set by gemeinde-suggestion clicks. Behaves like
  // "all events for THIS city/village" instead of substring search.
  const placeName = searchParams.get('placeName');
  if (placeName) filters.placeName = placeName;
  const placePostalCode = searchParams.get('placePostalCode');
  if (placePostalCode) filters.placePostalCode = placePostalCode;

  const eveningOnly = searchParams.get('eveningOnly');
  if (eveningOnly === 'true') filters.eveningOnly = true;

  // ── Enrichment filters (from Claude classification) ──
  const studentFriendly = searchParams.get('studentFriendly');
  if (studentFriendly === 'true') filters.studentFriendly = true;

  const familyFriendly = searchParams.get('familyFriendly');
  if (familyFriendly === 'true') filters.familyFriendly = true;

  const priceTier = searchParams.get('priceTier');
  if (priceTier && ['gratis', 'günstig', 'mittel', 'premium', 'unbekannt'].includes(priceTier)) {
    filters.priceTier = priceTier as NonNullable<typeof filters.priceTier>;
  }
  const priceTiers = searchParams.get('priceTiers');
  if (priceTiers) {
    const parsed = priceTiers.split(',').map(s => s.trim()).filter(Boolean)
      .filter(s => ['gratis', 'günstig', 'mittel', 'premium', 'unbekannt'].includes(s));
    if (parsed.length > 0) filters.priceTiers = parsed as NonNullable<typeof filters.priceTiers>;
  }

  const audience = searchParams.get('audience');
  if (audience) filters.audience = audience.split(',').map(t => t.trim()).filter(Boolean);

  const vibe = searchParams.get('vibe');
  if (vibe) filters.vibe = vibe.split(',').map(t => t.trim()).filter(Boolean);

  const setting = searchParams.get('setting');
  if (setting) filters.setting = setting.split(',').map(t => t.trim()).filter(Boolean);

  // v3: Anlass-Tags (ausgehen, date-night, afterwork, saufen-gehen, …).
  // Comma-separated. Matches events whose occasion_tags overlap ANY.
  const occasion = searchParams.get('occasion');
  if (occasion) filters.occasion = occasion.split(',').map(t => t.trim()).filter(Boolean);

  // v3: Binary price/barrier flags (happy-hour, studentenrabatt, barrierefrei, …).
  // Comma-separated. Matches events whose price_flags overlap ANY.
  const priceFlagsParam = searchParams.get('priceFlags');
  if (priceFlagsParam) filters.priceFlags = priceFlagsParam.split(',').map(t => t.trim()).filter(Boolean);

  const language = searchParams.get('language');
  if (language && ['deutsch', 'dialekt', 'englisch', 'mehrsprachig', 'ohne-sprache'].includes(language)) {
    filters.language = language as NonNullable<typeof filters.language>;
  }

  // Pagination params
  const limitParam = searchParams.get('limit');
  const requestedLimit = limitParam ? parseInt(limitParam, 10) : DEFAULT_PAGE_SIZE;
  filters.limit = Math.min(Math.max(1, requestedLimit), MAX_PAGE_SIZE);

  const cursor = searchParams.get('cursor');
  if (cursor) filters.cursor = cursor;

  // Legacy offset support (backwards compatible)
  const offset = searchParams.get('offset');
  if (offset) filters.offset = parseInt(offset, 10);

  // Sort mode: 'date' (default), 'score', or 'relevance'
  const sortParam = searchParams.get('sort');
  if (sortParam === 'score') filters.sort = 'score';
  if (sortParam === 'relevance') filters.sort = 'relevance';

  // Source name filter (god-role only — no auth check here, UI hides it for non-god)
  const sourceName = searchParams.get('sourceName');

  // Venue-centric filters
  const venueId = searchParams.get('venue_id');
  if (venueId) filters.venueId = venueId;

  const studentOnly = searchParams.get('student_only');
  if (studentOnly === 'true') filters.studentOnly = true;

  const localnessMin = searchParams.get('localness_min');
  if (localnessMin) filters.localnessMin = parseInt(localnessMin, 10);

  // Quality gate for landing page pagination parity
  const minQuality = searchParams.get('minQuality');

  // City filter for landing page pagination parity (venue.city + address fallback)
  const cityFilter = searchParams.get('city');

  // Student score mode: compute student relevance at query time, filter/sort by score
  const studentScoreMode = searchParams.get('studentScore') === 'true';

  // Free-only filter: only events with explicitly known free price
  const freeOnly = searchParams.get('freeOnly') === 'true';

  // Lightweight suggest mode: returns only id/title/category/location_name, skips exact count
  // Used by the autocomplete typeahead in FilterBar to avoid heavyweight DB queries on every keystroke
  const suggestMode = searchParams.get('suggest') === 'true';

  // Nur die Trefferzahl (Vorschau im Filterfenster, wenn die Treffer über
  // eine Seite hinausgehen): gleiche Filter, keine Zeilen.
  const countOnly = searchParams.get('countOnly') === 'true';

  // Bounding box filter: bbox=south_lat,west_lng,north_lat,east_lng
  const bboxParam = searchParams.get('bbox');
  if (bboxParam) {
    const parts = bboxParam.split(',').map(Number);
    if (parts.length === 4 && parts.every(n => !isNaN(n))) {
      filters.bbox = parts as [number, number, number, number];
    }
  }

  // Umkreis („In meiner Nähe“): near=lat,lng und radius=<km>. Geht einem
  // bbox vor; das Rechteck um den Kreis dient als Vorfilter, die genaue
  // Form kommt weiter unten als Streifen (src/lib/geo/radius-filter.ts).
  const near = parseNear(searchParams.get('near'), searchParams.get('radius'));
  if (near) filters.bbox = radiusBbox(near);

  // Include unmapped events (NULL coordinates) in a separate array
  const includeUnmapped = searchParams.get('includeUnmapped') === 'true';

  // Slim mode for the map/list view: returns only the fields the list +
  // markers actually render, drops description (often 500-2000 chars per
  // event) and enrichment arrays. Cuts payload from ~10 MB to ~1 MB on
  // a Steiermark-wide query, which is the dominant chunk of the 3-5 s
  // total response time on warm cache.
  const slimMode = searchParams.get('slim') === 'true';

  try {
    // Build the query — use untyped Supabase client (no Database generic),
    // so the chained filter methods return Record<string, unknown> rows
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const baseQuery = (supabase.from('events') as any);
    // Skip exact count for large queries — causes Supabase timeout on 77k+ events
    // Only count when: no cursor, limit small, AND a bundesland filter is set (not 'all')
    const hasBundeslandFilter =
      (filters.bundeslands && filters.bundeslands.some(b => b !== 'all')) ||
      (filters.bundesland && filters.bundesland !== 'all');
    const hasCategoryFilter = !!filters.category || (filters.categories && filters.categories.length > 0);
    const needsCount = !filters.cursor && (filters.limit <= 10000) && (hasBundeslandFilter || !!searchRegionId || !!filters.search || hasCategoryFilter || !!near);
    // Slim select for the map/list view — every field the cached
     // CachedEvent type lists, plus slug for routing. NO description, no
     // enrichment arrays (audience/vibe/etc.) — those are fetched on
     // demand by the detail modal via /api/events/[id].
    const slimSelect =
      'id, title, slug, start_date, end_date, location_name, address, ' +
      'postal_code, district, bundesland, latitude, longitude, category, ' +
      'tags, image_url, price_text, event_score, is_boosted, ' +
      // fn-25: Wissensstand zum Ort, damit Karte/Liste Pin und Distanz gaten können
      'geocoding_confidence, location_status, location_precision, location_resolution';
    let query = countOnly
      ? baseQuery.select('id', { count: 'exact', head: true })
      : suggestMode
      ? baseQuery.select('id, title, category, location_name')
      : slimMode
      ? baseQuery.select(slimSelect, needsCount ? { count: 'exact' } : undefined)
      : baseQuery.select(
          // NOTE: `suggested_description` / `suggested_price_text` were removed
          // in the v3 enrichment rework — the v2 pipeline writes directly to
          // `description`/`price_text`. Frontend falls back cleanly when these
          // props are undefined. Keeping them in the SELECT broke the entire
          // API call because PostgREST 400s on missing columns.
          'id, title, description, start_date, end_date, location_name, address, postal_code, district, bundesland, latitude, longitude, category, tags, image_url, price_text, price_min, price_max, ticket_url, source_name, source_url, organizer, visibility, event_score, is_boosted, slug, geocoding_confidence, location_status, location_precision, location_resolution, ' +
          'audience, vibe, setting, language, price_tier, duration_type, is_student_friendly, is_family_friendly, ' +
          'occasion_tags, price_flags',
          needsCount ? { count: 'exact' } : undefined
        );

    // visibility ist seit 20260428220000 NOT NULL DEFAULT 'public'
    // (verifiziert: alle 175k events haben visibility='public', 0 sind NULL).
    // Direkter eq-Filter erlaubt dem Planner Index-Nutzung — vorher hat
    // `OR visibility IS NULL` Bitmap-AND verhindert und SeqScan erzwungen.
    query = query.eq('visibility', 'public');

    // Publish status filter: by default only show published or low-confidence events
    // Admin/god users can pass includeAll=true to see all statuses.
    // publish_status ist seit 2026-04-29 NOT NULL DEFAULT 'published' —
    // also kein OR IS NULL mehr nötig. Nutzt jetzt idx_events_map_publishable.
    const includeAll = searchParams.get('includeAll') === 'true';
    if (!includeAll) {
      query = query.in('publish_status', ['published', 'published_low_confidence']);
    }

    // Only show future/current events by default
    const today = new Date().toISOString().slice(0, 10);
    query = query.gte('start_date', today);

    // Nur Events dieser Seite (SITE_COUNTRY). Die DE/CH-Events aus dem
    // Eventim-Feed bleiben in der DB, erscheinen hier aber nie; ein
    // ?countries=-Parameter wird ignoriert. Bundesland, Bezirk oder bbox
    // schließen sie nicht aus (Prod 2026-10-07: 1.007 DE-Events im
    // österreichischen Rechteck, 36 CH-Events mit österreichischem Bezirk).
    query = query.eq('country', SITE_COUNTRY);
    // Map-centric: only geocoded events (the old bbox also dropped NULL/0 coords;
    // verified 0 non-null AT events fell outside the old bbox). The viewport bbox,
    // when present, narrows further below.
    query = query.not('latitude', 'is', null).not('longitude', 'is', null);

    // Apply filters. Multi (.in) takes precedence over single (.eq) when both
    // are present so a callsite that migrated to multi can't be accidentally
    // narrowed by a stale single-value param.
    if (filters.bundeslands && filters.bundeslands.length > 0) {
      const ids = filters.bundeslands.filter(b => b !== 'all');
      if (ids.length > 0) query = query.in(REGION_COLUMN, ids);
    } else if (filters.bundesland && filters.bundesland !== 'all') {
      query = query.eq(REGION_COLUMN, filters.bundesland);
    }
    // Region aus dem Suchtext: zusätzlich zum gewählten Filter (nennt beides
    // verschiedene Regionen, gibt es zu Recht keine Treffer).
    if (searchRegionId) query = query.eq(REGION_COLUMN, searchRegionId);

    if (filters.districts && filters.districts.length > 0) {
      // Lowercase here because the DB column is canonical lowercase but the
      // FilterDrawer chip still sends Title Case from districtsAT.ts.
      query = query.in('district', filters.districts.map(d => d.toLowerCase()));
    } else if (filters.district) {
      query = query.ilike('district', filters.district);
    }

    if (sourceName) {
      query = query.eq('source_name', sourceName);
    }

    // Venue-centric filters
    if (filters.venueId) {
      query = query.eq('venue_id', filters.venueId);
    }

    if (filters.studentOnly || filters.localnessMin) {
      // Both student_only and localness_min require a venue lookup.
      // Fetch qualifying venue IDs, then filter events by those.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let venueQuery = (supabase.from('venues') as any).select('id');

      if (filters.studentOnly) {
        venueQuery = venueQuery.eq('is_student_relevant', true);
      }
      if (filters.localnessMin) {
        venueQuery = venueQuery.gte('localness_score', filters.localnessMin);
      }

      const { data: qualifyingVenues } = await venueQuery;

      if (qualifyingVenues && qualifyingVenues.length > 0) {
        const venueIds = qualifyingVenues.map((v: { id: string }) => v.id);
        query = query.in('venue_id', venueIds);
      } else {
        // No venues match criteria -- return empty
        const res = NextResponse.json({ events: [], total: 0, nextCursor: null, hasMore: false });
        res.headers.set('X-Total-Count', '0');
        return res;
      }
    }

    // Quality gate: minimum quality_score (for landing page pagination parity)
    if (minQuality) {
      const minQ = parseInt(minQuality, 10);
      if (!isNaN(minQ)) {
        query = query.gte('quality_score', minQ);
      }
    }

    // City filter: deterministic city matching via venue.city + address fallback
    if (cityFilter) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: cityVenues } = await (supabase.from('venues') as any)
        .select('id')
        .ilike('city', cityFilter);

      const cityVenueIds = (cityVenues ?? []).map((v: { id: string }) => v.id);

      if (cityVenueIds.length > 0) {
        // Events at matching venues OR events with city in address
        query = query.or(
          `venue_id.in.(${cityVenueIds.join(',')}),address.ilike.%${cityFilter}%`,
        );
      } else {
        // No venues match — fall back to address-only matching
        query = query.ilike('address', `%${cityFilter}%`);
      }
    }

    if (filters.tags && filters.tags.length > 0) {
      // Events mit IRGENDEINEM der Tags. Früher über eine Tabelle
      // event_tags, die es nie gab: jeder Tag-Filter kam still leer zurück.
      query = query.overlaps('tags', filters.tags);
    } else if (filters.categories && filters.categories.length > 0) {
      query = query.in('category', filters.categories);
    } else if (filters.category) {
      // Backwards compatible: single category filter on the events table
      query = query.eq('category', filters.category);
    }

    if (filters.dateFrom) {
      query = query.gte('start_date', filters.dateFrom);
    }

    if (filters.dateTo) {
      query = query.lte('start_date', filters.dateTo + 'T23:59:59');
    }

    // Search prefilter via the search_event_ids RPC (uses the partial
    // gin_trgm functional index over the concatenated search columns).
    // RPC returns matching ids; we then narrow with id-IN. Cap on
    // the IN-list because PostgREST URL has a 16 KB header cap — UUIDs
    // are 37 chars so 250 ids ≈ 9 KB plus the rest of the filter URL.
    // The RPC gets the list's own base filters (future, SITE_COUNTRY,
    // coordinates) and orders by start_date, id: the cap must only count
    // showable events and always cut the same way. Without that it cut 250
    // arbitrary ids incl. past events and identical requests returned
    // 76 vs. 102 events (2026-09-25).
    // For broader queries we'll need a comprehensive RPC that takes
    // all filters and returns events directly (no id round-trip).
    if (filters.search) {
      const sanitizedSearch = filters.search.replace(/[,.*()%_\\]/g, '').trim();
      if (sanitizedSearch) {
        const normalized = sanitizedSearch.toLowerCase();
        const synonymCategories = SEARCH_SYNONYMS[normalized] ?? [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: matchedRows, error: rpcErr } = await (supabase.rpc as any)(
          'search_event_ids',
          {
            q: sanitizedSearch,
            max_ids: SEARCH_MAX_IDS,
            from_date: today,
            // Nie weglassen: countries=NULL heißt in der RPC "alle Länder",
            // DE/CH-Treffer würden dann Plätze der 250-ID-Kappe belegen.
            countries: [SITE_COUNTRY],
            require_coords: true,
          },
        );
        if (rpcErr) {
          console.error('search_event_ids RPC failed, falling back to ILIKE OR-clause:', rpcErr);
          let orClause = `title.ilike.%${sanitizedSearch}%,location_name.ilike.%${sanitizedSearch}%,address.ilike.%${sanitizedSearch}%,category.ilike.%${sanitizedSearch}%`;
          for (const cat of synonymCategories) {
            orClause += `,category.eq.${cat.replace(/,/g, '')}`;
          }
          query = query.or(orClause);
        } else {
          const matchedIds = (matchedRows ?? []).map((r: { id: string }) => r.id);
          if (matchedIds.length > 0) {
            // Texttreffer gewinnen — auch wenn das Wort ein Synonym ist.
            // Bis 2026-10-11 ersetzte die Synonym-Kategorie den Suchtext:
            // „Jazz", „Rock" und „Konzert" lieferten alle dieselben
            // ~13.000 Musik-Events, für den Nutzer sah es aus, als hinge
            // die Suche an der vorigen Eingabe (Ticket: Suche nimmt zweite
            // Eingabe nicht). Beides per OR zu kombinieren sprengt die
            // URL (250 IDs ≈ 9 KB), deshalb Vorrang statt Vereinigung.
            query = query.in('id', matchedIds);
          } else if (synonymCategories.length > 0) {
            // Auffangnetz: kein Texttreffer, aber ein bekanntes
            // Kategorie-Wort („konzerte", „feste") → ganze Kategorie.
            query = query.in('category', synonymCategories);
          } else {
            const res = NextResponse.json({ events: [], total: 0, nextCursor: null, hasMore: false });
            res.headers.set('X-Total-Count', '0');
            return res;
          }
        }
      }
    }

    // Price filters intentionally include events with null prices (free/unpriced events)
    // so users searching by price range still see free events in results
    if (filters.priceMin !== undefined) {
      query = query.or(`price_min.gte.${filters.priceMin},price_min.is.null`);
    }

    if (filters.priceMax !== undefined) {
      query = query.or(`price_max.lte.${filters.priceMax},price_max.is.null`);
    }

    // Evening-Filter: "Abend" = ab 17:00 LOKALZEIT (Europe/Vienna).
    // start_date ist timestamptz und wird von PostgREST als UTC-String
    // gematcht — gemessen 2026-07-13 (Stunden-Histogramm künftiger
    // Musik/Nightlife-Events): Peak bei UTC 17–18 = 19–20 Uhr Wien, die
    // Daten liegen also überwiegend als ECHTE UTC vor (seit Feratel-Fix
    // #71; Alt-Bestand teils naive Vienna-als-UTC gemischt).
    // Fenster T15–T23 deckt: 17:00-Lokal-Start im Sommer (15 UTC) und
    // Winter (16 UTC) plus die naive gespeicherten Alt-Events (17–23).
    // Bewusst leicht über-inklusiv (16-Uhr-Winter-Events rutschen mit
    // rein) — besser als die vorherige Lücke, die ALLE 17:00–18:59-
    // Lokal-Starts (~1.700 Events) aus dem Abend-Filter warf.
    if (filters.eveningOnly) {
      query = query.or(
        'start_date.like.*T15:%,' +
        'start_date.like.*T16:%,' +
        'start_date.like.*T17:%,' +
        'start_date.like.*T18:%,' +
        'start_date.like.*T19:%,' +
        'start_date.like.*T20:%,' +
        'start_date.like.*T21:%,' +
        'start_date.like.*T22:%,' +
        'start_date.like.*T23:%,' +
        'start_date.not.like.*T%'
      );
    }

    // ── Enrichment filters ──
    // These apply to events classified by the Claude-based enrichment
    // step. Events without enrichment data fall out of these filters —
    // acceptable because the wizard-type UX these power is only
    // meaningful against enriched rows anyway.
    if (filters.studentFriendly) {
      query = query.eq('is_student_friendly', true);
    }
    if (filters.familyFriendly) {
      query = query.eq('is_family_friendly', true);
    }
    if (filters.priceTiers && filters.priceTiers.length > 0) {
      query = query.in('price_tier', filters.priceTiers);
    } else if (filters.priceTier) {
      query = query.eq('price_tier', filters.priceTier);
    }
    if (filters.language) {
      query = query.eq('language', filters.language);
    }
    if (filters.audience && filters.audience.length > 0) {
      // PostgREST `ov` operator on text[] columns (GIN-indexed):
      // matches when the column shares ANY element with the filter list.
      query = query.overlaps('audience', filters.audience);
    }
    if (filters.vibe && filters.vibe.length > 0) {
      query = query.overlaps('vibe', filters.vibe);
    }
    if (filters.setting && filters.setting.length > 0) {
      query = query.overlaps('setting', filters.setting);
    }
    // v3 additions — occasion_tags + price_flags. Same `ov` semantics.
    if (filters.occasion && filters.occasion.length > 0) {
      query = query.overlaps('occasion_tags', filters.occasion);
    }
    if (filters.priceFlags && filters.priceFlags.length > 0) {
      query = query.overlaps('price_flags', filters.priceFlags);
    }

    // Bounding box filter for viewport-based loading
    if (filters.bbox) {
      const [southLat, westLng, northLat, eastLng] = filters.bbox;
      query = query
        .gte('latitude', southLat)
        .lte('latitude', northLat)
        .gte('longitude', westLng)
        .lte('longitude', eastLng);
    }
    if (near) query = query.or(radiusOrClause(near));

    // Place-scope filter — set by clicking a Gemeinde in the search
    // dropdown. Match events that "belong to" that place via any of:
    //   - postal_code = placePostalCode
    //   - location_name ILIKE %placeName%
    //   - address ILIKE %placeName%
    // Combined with bundesland (when set) via AND so we don't pull in
    // unrelated events that happen to share a name fragment.
    if (filters.placeName) {
      const sanitized = filters.placeName.replace(/[,.*()%_\\]/g, '').trim();
      if (sanitized) {
        const orParts: string[] = [
          `location_name.ilike.%${sanitized}%`,
          `address.ilike.%${sanitized}%`,
        ];
        if (filters.placePostalCode) {
          // Exact PLZ match — caught from gemeinden.json
          orParts.push(`postal_code.eq.${filters.placePostalCode}`);
        }
        query = query.or(orParts.join(','));
      }
    }

    if (filters.sort === 'relevance') {
      // Relevance sort: fetch by score descending, then re-rank in memory
      // combining quality_score * 0.7 + recency * 0.3
      // (interaction_popularity deferred until event_interactions table exists)
      query = query.order('event_score', { ascending: false, nullsFirst: false });
      query = query.order('id', { ascending: false });

      // Cursor-based pagination uses same logic as score sort
      if (filters.cursor) {
        const { data: cursorEvent } = await supabase
          .from('events')
          .select('event_score, id')
          .eq('id', filters.cursor)
          .single();

        if (cursorEvent) {
          const cursorScore = cursorEvent.event_score;
          if (cursorScore !== null && cursorScore !== undefined && cursorScore > 0) {
            query = query.or(
              `event_score.lt.${cursorScore},` +
              `and(event_score.eq.${cursorScore},id.lt.${cursorEvent.id}),` +
              `event_score.is.null`
            );
          } else if (cursorScore !== null && cursorScore !== undefined) {
            query = query.or(
              `and(event_score.eq.0,id.lt.${cursorEvent.id}),` +
              `event_score.is.null`
            );
          } else {
            query = query.or(
              `and(event_score.is.null,id.lt.${cursorEvent.id})`
            );
          }
        }
      }
    } else if (filters.sort === 'score') {
      // Score sort: highest score first (NULLS LAST), then id descending for stability
      query = query.order('event_score', { ascending: false, nullsFirst: false });
      query = query.order('id', { ascending: false });

      // Cursor-based pagination for score sort:
      // NULL scores are treated as 0 via COALESCE semantics.
      // Use (score < cursor_score) OR (score = cursor_score AND id < cursor_id)
      // For NULL scores: (score IS NULL AND cursor_score > 0) OR (score IS NULL AND cursor_score = 0 AND id < cursor_id)
      if (filters.cursor) {
        const { data: cursorEvent } = await supabase
          .from('events')
          .select('event_score, id')
          .eq('id', filters.cursor)
          .single();

        if (cursorEvent) {
          const cursorScore = cursorEvent.event_score;
          if (cursorScore !== null && cursorScore !== undefined && cursorScore > 0) {
            // Cursor has a positive score. Include: lower scores, same score + lower id, all NULLs
            query = query.or(
              `event_score.lt.${cursorScore},` +
              `and(event_score.eq.${cursorScore},id.lt.${cursorEvent.id}),` +
              `event_score.is.null`
            );
          } else if (cursorScore !== null && cursorScore !== undefined) {
            // Cursor score is exactly 0 (non-null). Include: same score(0) + lower id, all NULLs
            query = query.or(
              `and(event_score.eq.0,id.lt.${cursorEvent.id}),` +
              `event_score.is.null`
            );
          } else {
            // Cursor score IS NULL. Continue within the NULL block: only lower ids.
            query = query.or(
              `and(event_score.is.null,id.lt.${cursorEvent.id})`
            );
          }
        }
      }
    } else {
      // Default: order by start_date, then id for stable cursor pagination
      query = query.order('start_date', { ascending: true });
      query = query.order('id', { ascending: true });

      // Cursor-based pagination: fetch events after the cursor event
      if (filters.cursor) {
        // Look up the cursor event's start_date to position the query
        const { data: cursorEvent } = await supabase
          .from('events')
          .select('start_date, id')
          .eq('id', filters.cursor)
          .single();

        if (cursorEvent) {
          // Get events that come after the cursor in sort order:
          // (start_date > cursor_date) OR (start_date = cursor_date AND id > cursor_id)
          query = query.or(
            `start_date.gt.${cursorEvent.start_date},` +
            `and(start_date.eq.${cursorEvent.start_date},id.gt.${cursorEvent.id})`
          );
        }
      }
    }

    if (countOnly) {
      const { count: onlyCount, error: countErr } = await query;
      if (countErr) {
        console.error('Supabase count error:', countErr);
        return NextResponse.json({ error: 'Fehler beim Zählen' }, { status: 500 });
      }
      const res = NextResponse.json({ total: onlyCount ?? 0 });
      res.headers.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
      return res;
    }

    // Apply limit (fetch one extra to determine if there's a next page)
    // Student score mode loads all candidates (offset-paged after scoring in JS)
    const fetchLimit = studentScoreMode ? 500 : filters.limit + 1;
    if (filters.offset && !filters.cursor && !studentScoreMode) {
      // Legacy offset support
      query = query.range(filters.offset, filters.offset + fetchLimit - 1);
    } else {
      query = query.limit(fetchLimit);
    }

    const { data: events, error, count } = await query;

    if (error) {
      console.error('Supabase query error:', error);
      return NextResponse.json(
        { error: 'Fehler beim Laden der Events' },
        { status: 500 }
      );
    }

    // NOTE: Dedup moved to client-side. Server returns all events as-is
    // to not break cursor-based pagination (dedup was eating events and
    // causing the progressive loader to stop after ~6k of 77k events).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let allFetched: any[] = events || [];


    // Relevance re-ranking: combine quality_score and recency in memory
    if (filters.sort === 'relevance' && allFetched.length > 0) {
      const now = Date.now();
      allFetched = [...allFetched].sort((a, b) => {
        const scoreA = computeRelevance(a as Record<string, unknown>, now);
        const scoreB = computeRelevance(b as Record<string, unknown>, now);
        return scoreB - scoreA;
      });
    }

    // Free-only filter: only events with explicitly known free price
    if (freeOnly) {
      allFetched = allFetched.filter((e) =>
        isFreeEvent(e as { price_min: number | null; price_text: string | null }),
      );
    }

    // Student score mode: compute score, filter, sort, offset-paginate
    if (studentScoreMode) {
      const scored = allFetched
        .map((e) => {
          const ev = e as Record<string, unknown>;
          return {
            event: e,
            studentScore: computeStudentScore({
              title: String(ev.title ?? ''),
              category: (ev.category as string) ?? null,
              price_min: (ev.price_min as number) ?? null,
              price_text: (ev.price_text as string) ?? null,
              start_date: String(ev.start_date ?? ''),
            }),
          };
        })
        .filter((s) => s.studentScore >= MIN_STUDENT_SCORE);

      // Sort by studentScore DESC, then start_date ASC (for time-critical contexts),
      // then event_score DESC as tiebreaker
      scored.sort((a, b) => {
        if (b.studentScore !== a.studentScore) return b.studentScore - a.studentScore;
        const aDate = new Date(String((a.event as Record<string, unknown>).start_date)).getTime();
        const bDate = new Date(String((b.event as Record<string, unknown>).start_date)).getTime();
        if (aDate !== bDate) return aDate - bDate;
        return ((b.event as Record<string, unknown>).event_score as number ?? 0) -
               ((a.event as Record<string, unknown>).event_score as number ?? 0);
      });

      // Offset pagination (not cursor — score is computed at query time)
      const offsetVal = filters.offset ?? 0;
      const studentTotal = scored.length;
      const studentPage = scored.slice(offsetVal, offsetVal + filters.limit);
      const studentHasMore = offsetVal + filters.limit < studentTotal;

      const responseBody = {
        events: studentPage.map((s) => s.event),
        total: studentTotal,
        hasMore: studentHasMore,
        nextCursor: null, // offset-based, no cursor
      };

      const response = NextResponse.json(responseBody);
      // Student-Score wird zur Query-Zeit aus den existing events gerechnet,
      // die Underlying-Daten ändern sich nur 1×/Tag (manueller Scrape) →
      // 1 h TTL + 24 h SWR ist sicher.
      response.headers.set(
        'Cache-Control',
        'public, s-maxage=7200, stale-while-revalidate=86400'
      );
      response.headers.set('X-Total-Count', String(studentTotal));
      return response;
    }

    const hasMore = allFetched.length > filters.limit;
    const pageEvents = hasMore ? allFetched.slice(0, filters.limit) : allFetched;
    const nextCursor = hasMore && pageEvents.length > 0
      ? String((pageEvents[pageEvents.length - 1] as Record<string, unknown>).id)
      : null;

    const totalCount = count ?? 0;

    // Fetch unmapped events (NULL coordinates) separately when requested
    // These are NOT mixed into the main bbox-filtered results
    let unmappedEvents: unknown[] | undefined;
    if (includeUnmapped && !suggestMode) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let unmappedQuery = (supabase.from('events') as any).select(
        'id, title, description, start_date, end_date, location_name, address, postal_code, district, bundesland, latitude, longitude, category, image_url, price_text, price_min, price_max, ticket_url, source_name, source_url, organizer, visibility, event_score, slug, geocoding_confidence, location_status, location_precision, location_resolution'
      );
      unmappedQuery = unmappedQuery.eq('visibility', 'public');
      if (!includeAll) {
        unmappedQuery = unmappedQuery.in('publish_status', ['published', 'published_low_confidence']);
      }
      unmappedQuery = unmappedQuery.gte('start_date', today);
      // Gleicher Länderfilter wie die Hauptabfrage: ohne ihn kamen hier
      // DE/CH-Events ohne Koordinaten mit (Prod: 1.307 DE, 30 CH).
      unmappedQuery = unmappedQuery.eq('country', SITE_COUNTRY);
      // Match events where either coordinate is NULL
      unmappedQuery = unmappedQuery.or('latitude.is.null,longitude.is.null');

      // Apply same content filters (bundesland, category, search) but NOT bbox
      if (filters.bundeslands && filters.bundeslands.length > 0) {
        const ids = filters.bundeslands.filter(b => b !== 'all');
        if (ids.length > 0) unmappedQuery = unmappedQuery.in(REGION_COLUMN, ids);
      } else if (filters.bundesland && filters.bundesland !== 'all') {
        unmappedQuery = unmappedQuery.eq(REGION_COLUMN, filters.bundesland);
      }
      if (searchRegionId) unmappedQuery = unmappedQuery.eq(REGION_COLUMN, searchRegionId);
      if (filters.categories && filters.categories.length > 0) {
        unmappedQuery = unmappedQuery.in('category', filters.categories);
      } else if (filters.category) {
        unmappedQuery = unmappedQuery.eq('category', filters.category);
      }
      if (filters.search) {
        const sanitizedSearch = filters.search.replace(/[,.*()%_\\]/g, '').trim();
        if (sanitizedSearch) {
          const normalized = sanitizedSearch.toLowerCase();
          const synonymCategories = SEARCH_SYNONYMS[normalized] ?? [];
          let orClause = `title.ilike.%${sanitizedSearch}%,location_name.ilike.%${sanitizedSearch}%,address.ilike.%${sanitizedSearch}%,category.ilike.%${sanitizedSearch}%`;
          for (const cat of synonymCategories) {
            const safeCat = cat.replace(/,/g, '');
            orClause += `,category.eq.${safeCat}`;
          }
          unmappedQuery = unmappedQuery.or(orClause);
        }
      }

      unmappedQuery = unmappedQuery.order('start_date', { ascending: true }).limit(200);

      const { data: unmappedData } = await unmappedQuery;
      unmappedEvents = unmappedData || [];
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const responseBody: Record<string, any> = {
      events: pageEvents,
      total: totalCount,
      nextCursor,
      hasMore,
    };
    if (unmappedEvents !== undefined) {
      responseBody.unmappedEvents = unmappedEvents;
    }

    const response = NextResponse.json(responseBody);

    // Edge-Cache: 1 h frisch + 24 h SWR. Cache-Key = volle URL inkl. aller
    // Query-Params, also wird jede Filter-Kombination separat im Vercel CDN
    // gehalten. Daten ändern sich nur durch manuellen Scrape (1×/Tag) →
    // 2 h TTL ist sicher; SWR-24h fängt jede Lücke zwischen Cron-Hits ab.
    // Pre-Warm via /api/cron/warm-cache (stündlich) hält die Top-Kombis
    // permanent warm — 2 h TTL gibt 1 h Puffer falls ein Cron-Lauf
    // mal scheitert (war vorher 1 h TTL = jeder fail führte zu Cold-Path
    // bei Usern und PgBouncer-Storm beim nächsten Cron).
    response.headers.set(
      'Cache-Control',
      'public, s-maxage=7200, stale-while-revalidate=86400'
    );

    // Pagination metadata headers
    response.headers.set('X-Total-Count', String(totalCount));
    if (nextCursor) {
      response.headers.set('X-Next-Cursor', nextCursor);
    }

    return response;
  } catch (err) {
    console.error('API Error:', err);
    return NextResponse.json(
      { error: 'Fehler beim Laden der Events' },
      { status: 500 }
    );
  }
}
