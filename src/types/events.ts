export interface Event {
  id: string;
  source_type?: string;
  source_id: string | null;
  source_name: string | null;
  source_url: string | null;
  title: string;
  description: string | null;
  /** fn-17 Slice 3: gecachte EN-Übersetzung (Lazy via Gemini beim ersten /en-View) */
  title_en?: string | null;
  description_en?: string | null;
  translated_at?: string | null;
  start_date: string;
  end_date: string | null;
  /** fn-23: schema.org-Eventstatus. Steuert `eventStatus` im JSON-LD. */
  event_status?: 'scheduled' | 'cancelled' | 'postponed' | 'rescheduled' | 'moved_online' | null;
  /** fn-23: alter Termin vor einer Verschiebung (Google: previousStartDate). */
  previous_start_date?: string | null;
  is_all_day?: boolean;
  location_name: string | null;
  address: string | null;
  postal_code: string | null;
  bundesland: string | null;
  /** ISO-Ländercode (AT/DE/CH) — DB-Spalte seit der Eventim-Integration,
   *  Default 'AT'. Fehlte bislang am Frontend-Typ. */
  country?: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  category: string | null;
  price_text: string | null;
  price_min: number | null;
  price_max: number | null;
  image_url: string | null;
  /** Zusätzliche Bilder (z.B. von Veranstaltern) — speist die Hero-Diashow
   *  auf der Detailseite. image_url ist üblicherweise images[0]. */
  images?: string[] | null;
  image_width?: number | null;
  image_height?: number | null;
  organizer: string | null;
  tags: string[] | null;
  ticket_url?: string | null;
  visibility?: string;
  geocoding_confidence?: string | null;
  geocoding_source?: string | null;
  /** fn-25: Wissensstand zum Ort (venue_confirmed | address_confirmed |
   *  municipality_only | region_only | unresolved | conflict | online).
   *  NULL bei Zeilen, die seit der Umstellung noch nicht neu geschrieben wurden. */
  location_status?: string | null;
  /** fn-25: räumliche Genauigkeit der gespeicherten Position. */
  location_precision?: string | null;
  /** fn-25: Protokoll der Ortsentscheidung; `allowed` steuert Pin/Anreise/Distanz. */
  location_resolution?: {
    allowed?: { pin?: boolean; route?: boolean; distance?: boolean; municipality_page?: boolean };
    status?: string;
    precision?: string;
    reasons?: string[];
    gemeinde?: { name?: string | null; bundesland?: string | null } | null;
  } | null;
  /** fn-25: Herkunft je Ortsfeld. */
  location_provenance?: Record<string, string> | null;
  /** fn-25: Veranstaltungsort exakt wie von der Quelle geliefert. */
  location_name_raw?: string | null;
  publish_status?: 'draft' | 'published' | 'published_low_confidence' | 'suppressed' | 'needs_review' | 'expired' | 'duplicate';
  quality_score?: number | null;
  raw_event_id?: string | null;
  duplicate_of?: string | null;
  dedup_score?: number | null;
  dedup_cluster_id?: string | null;
  event_score?: number;
  score_updated_at?: string;
  /** Paid boosting (fn-Firmen Phase 2): rendered unclustered + highlighted on
   *  the map, ranked first in featured/score lists. Set via admin boost API. */
  is_boosted?: boolean;
  boost_until?: string | null;
  boost_tier?: 'boost' | 'abo' | 'scraper' | null;
  slug?: string | null;
  venue_id?: string | null;
  venue_match_confidence?: number | null;
  venue_match_stage?: number | null;
  event_series_id?: string | null;
  content_fingerprint?: string | null;
  /** FK to parent event (e.g. festival umbrella event for derived artist events). */
  parent_event_id?: string | null;
  // Category classifier provenance. The canonical `category` and `tags` above
  // are produced by the central classifier; these fields record how.
  source_category_raw?: string | null;
  source_tags_raw?: string[] | null;
  category_confidence?: CategoryConfidence | null;
  category_source?: CategorySource | null;
  category_version?: string | null;
  category_locked?: boolean;
  category_needs_review?: boolean;
  category_reason?: string | null;
  category_candidates?: CategoryCandidate[] | null;
  // Enrichment layer — populated by src/scripts/enrich-openai.ts. All
  // are nullable because older rows (or rows from scrapers that
  // haven't been enriched yet) won't have them.
  //
  // See docs/TAXONOMY.md §3 for the full closed vocabulary of each axis.
  audience?: string[] | null;
  vibe?: string[] | null;
  setting?: string[] | null;
  language?: string | null;
  price_tier?: 'gratis' | 'günstig' | 'mittel' | 'premium' | 'unbekannt' | null;
  duration_type?: 'kurz' | 'abend' | 'ganztag' | 'mehrtägig' | 'dauerausstellung' | 'nacht-bis-morgen' | '24-stunden' | '48-stunden' | null;
  is_student_friendly?: boolean | null;
  is_family_friendly?: boolean | null;
  /**
   * Taxonomy v3 additions — "Anlass-Tags" like ausgehen, date-night,
   * afterwork, saufen-gehen, wochenendplan. 0-3 per event.
   */
  occasion_tags?: string[] | null;
  /**
   * Taxonomy v3 additions — binary price/barrier flags: happy-hour,
   * studentenrabatt, barrierefrei, kinderwagengeeignet, freier-eintritt.
   * Complements price_tier (which is a coarse bucket).
   */
  price_flags?: string[] | null;
  suggested_description?: string | null;
  suggested_price_text?: string | null;
  enrichment_version?: string | null;
  enrichment_at?: string | null;
  /** Bildnachweis der Quelle (Fotograf/Copyright), z. B. Feratel `images.copyright`. */
  image_credit?: string | null;
  created_at: string;
  updated_at: string;
}

export type CategoryConfidence =
  | 'manual'
  | 'rules_exact'
  | 'rules_high'
  | 'rules_medium'
  | 'rules_low'
  | 'ai'
  | 'ai_low';

export type CategorySource = 'manual' | 'rules' | 'ai' | 'enrichment';

export interface CategoryCandidate {
  category: string;
  score: number;
  evidence?: string[];
}

export interface ScrapedEvent {
  source_id: string;
  source_name: string;
  /**
   * Frühere source_id desselben Termins, wenn ein Scraper seine ID-Bildung
   * geändert hat. Der Schreibpfad schlüsselt die alte Zeile einmalig um
   * (src/lib/db/source-id-migration.ts), statt eine zweite anzulegen.
   * Mehrere, wenn die ID-Bildung sich mehrmals geändert hat und noch Zeilen
   * jeder Fassung stehen können (gemeinde-registry: gekürzte ID und Hash
   * des früheren Titels).
   */
  previous_source_id?: string | string[];
  /**
   * Public-facing source URL. Nullable because some scrapers (notably
   * Feratel-Deskline via webapi.deskline.net) only have backend API
   * endpoints which aren't usable by humans or our enrichment fetcher.
   * The DB column allows NULL to match.
   */
  source_url: string | null;
  title: string;
  description?: string;
  start_date: string;
  end_date?: string;
  location_name?: string;
  address?: string;
  postal_code?: string;
  bundesland?: string;
  district?: string;
  latitude?: number;
  longitude?: number;
  category?: string;
  price_text?: string;
  price_min?: number;
  price_max?: number;
  image_url?: string;
  /**
   * Image dimensions, when known. Populated by scrapers that pull HTML
   * width/height attrs (via `extractImageCandidate()`) or by the sync
   * helper that extracts them from CDN URL patterns. Optional — many
   * scrapers and most og:image-only sources won't have them.
   * Additive; never required.
   */
  image_width?: number;
  image_height?: number;
  organizer?: string;
  tags?: string[];
  ticket_url?: string;
  /** Venue ID from the registry (set by RegistryBasedScraper) */
  venue_id?: string;
  /** FK to parent event for derived events (e.g. "Artist at Festival"). */
  parent_event_id?: string;
  /** Source type override (e.g. 'derived' for lineup-generated events). */
  source_type?: string;
  /** ISO country code (AT/DE/CH). Defaults to 'AT' at the DB level when absent. */
  country?: string;
  /**
   * When true (and `category` is set), the source provides an authoritative
   * category (e.g. the Eventim feed code map) and the text classifier in the
   * write-path must NOT override it.
   */
  category_locked?: boolean;
  /** Begründung der Sperre für `category_reason` (Standard: Eventim-Code-Map). */
  category_lock_reason?: string;
  /**
   * Strukturierte Facetten aus der Quelle (Feratel holidayThemes/criteria).
   * Werte aus enrichment-taxonomy.ts; `undefined` = Quelle sagt nichts, der
   * Schreibpfad behält dann den bestehenden Wert.
   */
  audience?: string[];
  setting?: string[];
  occasion_tags?: string[];
  price_flags?: string[];
  language?: 'deutsch' | 'dialekt' | 'englisch' | 'mehrsprachig' | 'ohne-sprache';
  is_family_friendly?: boolean;
  /** Bildnachweis der Quelle (Fotograf/Copyright), sofern geliefert. */
  image_credit?: string;
  /**
   * Von der Quelle ausdrücklich genannter Ort/Gemeinde (Eventim `eventCity`,
   * Feratel `town`, Gemeinde-Kalender: die eigene Gemeinde). Getrennt vom
   * Veranstaltungsort (`location_name`), der ein Venue-Name ist (fn-25).
   */
  city?: string;
  /** Venue-Kennung der Quelle im Namensraum der Quelle, z. B. `eventim:12345`. */
  source_venue_id?: string;
  /**
   * Genauigkeit, die der Adapter für `latitude`/`longitude` behauptet:
   * `venue` (Koordinate des Veranstaltungsorts aus einem strukturierten
   * Feed), `address` (geocodierte Adresse), `municipality`/`postcode`
   * (Gemeinde- bzw. PLZ-Mittelpunkt), `region` (Regions-/Bundeslandzentrum,
   * wird nicht als Position übernommen). Fehlt: `unknown`, die Position
   * wird gespeichert, aber nicht als bestätigt behandelt.
   */
  coords_precision?: 'venue' | 'address' | 'municipality' | 'postcode' | 'region' | 'unknown';
  /** fn-25: Die Quelle lieferte eine Adresse, die verworfen wurde (z. B.
   *  Seitenadresse des Kalenders für viele verschiedene Veranstaltungsorte,
   *  oder eine Venue-Adresse in einem anderen Ort als dem genannten, oder
   *  die Privatanschrift des Veranstalters neben einem anderen Treffpunkt).
   *  Der Schreibpfad entfernt dann auch eine früher gespeicherte Adresse. */
  address_rejected?: 'page_boilerplate' | 'venue_other_town' | 'organizer_home';
  /** Die Quelle stützt keinen Gratis-Preis: ihr Text nennt "frei" nur neben
   *  einem Betrag (Kinder, Shuttle, Schnapserl). Der Schreibpfad entfernt
   *  dann ein früher gespeichertes "Eintritt frei" samt Stufe und Flag. */
  price_rejected?: 'unclear_free';
}

export interface EventFilters {
  /** @deprecated single-value, kept for legacy callers — use bundeslands */
  bundesland?: string;
  /** Multi-bundesland filter: events whose bundesland is ANY of these */
  bundeslands?: string[];
  /** @deprecated single-value, kept for legacy callers — use districts */
  district?: string;
  /** Multi-district filter: events whose district is ANY of these */
  districts?: string[];
  /** @deprecated single-value, kept for legacy callers — use categories */
  category?: string;
  /** Multi-category filter: events whose category is ANY of these */
  categories?: string[];
  /** Multi-tag filter: events matching ANY of the provided tags */
  tags?: string[];
  /** Nur Anzeige: Name des Themas hinter `tags` (z. B. Saison), geht nicht an die API. */
  topicLabel?: string;
  dateFrom?: string;
  dateTo?: string;
  priceMin?: number;
  priceMax?: number;
  search?: string;
  eveningOnly?: boolean;
  limit?: number;
  offset?: number;
  /** Cursor-based pagination: ID of last event from previous page */
  cursor?: string;
  /** Sort order: 'date' (default), 'score', or 'relevance' */
  sort?: 'date' | 'score' | 'relevance';
  /** Bounding box filter: [south_lat, west_lng, north_lat, east_lng] */
  bbox?: [number, number, number, number];
  /** Gewählte Gemeinde der Karte: ihre Fläche ([lng, lat]) schränkt ein, der
   *  Name steht im Filter-Knopf. */
  area?: { key: string; label: string; bbox: [number, number, number, number]; polygons: [number, number][][][] };
  /** Nur Anzeige: Ort hinter `bbox`, wenn es zu ihm keine Fläche gibt. */
  bboxLabel?: string;
  /** Compound place-scope filter from gemeinde click. Matches events
   *  where postal_code = placePostalCode OR location_name/address ILIKE
   *  %placeName%. Combined with bundesland to give "all events for THIS
   *  city/village", not just substring search. */
  placeName?: string;
  placePostalCode?: string;
  /** Filter by scraper source_name (god-role only) */
  sourceName?: string;
  /** Filter events by venue ID */
  venueId?: string;
  /** Only show events at student-relevant venues */
  studentOnly?: boolean;
  /** Minimum localness score of the venue (0-100) */
  localnessMin?: number;
  // ── Enrichment filters (populated by Claude-based event enrichment) ──
  /** Only events where Claude flagged is_student_friendly=true. */
  studentFriendly?: boolean;
  /** Only events where Claude flagged is_family_friendly=true. */
  familyFriendly?: boolean;
  /** @deprecated single-value, kept for legacy callers — use priceTiers */
  priceTier?: 'gratis' | 'günstig' | 'mittel' | 'premium' | 'unbekannt';
  /** Multi price-tier filter: events whose price_tier is ANY of these */
  priceTiers?: ('gratis' | 'günstig' | 'mittel' | 'premium' | 'unbekannt')[];
  /** Audience filter: studenten | familien-mit-kindern | senioren | paare | ... */
  audience?: string[];
  /** Vibe filter: rave | gemütlich | kulturell | romantisch | ... */
  vibe?: string[];
  /** Setting filter: indoor | outdoor | am-see | in-den-bergen | warehouse | ... */
  setting?: string[];
  /** Language: deutsch | dialekt | englisch | mehrsprachig | ohne-sprache */
  language?: 'deutsch' | 'dialekt' | 'englisch' | 'mehrsprachig' | 'ohne-sprache';
  /** Occasion filter: ausgehen | afterwork | date-night | saufen-gehen | ... */
  occasion?: string[];
  /** Price flag filter: happy-hour | studentenrabatt | barrierefrei | ... */
  priceFlags?: string[];
}

/**
 * Event Hauptkategorien.
 * Single source of truth: docs/TAXONOMY.md §2.
 * Code mirror: src/lib/category-classifier/taxonomy.ts CATEGORIES[].
 *
 * Union of v3 (current, 11 + Sonstiges) and v1/v2 legacy names kept as
 * deprecated aliases so the rule-based classifier (`src/lib/category-
 * classifier/rules.ts`) still compiles. Legacy values get migrated to v3
 * at the DB boundary via migrateOldCategory() in taxonomy.ts, and by the
 * SQL migration 20260423_taxonomy_v3.sql at runtime.
 */
export type Category =
  // v3 Hauptkategorien (target state)
  | 'Musik'
  | 'Kultur & Bühne'
  | 'Nightlife & Party'
  | 'Essen & Trinken'
  | 'Märkte & Feste'
  | 'Sport & Bewegung'
  | 'Natur & Abenteuer'
  | 'Wissen & Karriere'
  | 'Familie & Kinder'
  | 'Community & Freizeit'
  | 'Wellness & Spiritualität'
  | 'Sonstiges'
  // v1/v2 legacy names — kept as aliases so rules.ts compiles and old
  // DB rows don't produce type errors. @deprecated, will be removed
  // after the enrichment rerun and SQL migration are both done.
  /** @deprecated Use 'Kultur & Bühne' */
  | 'Kultur'
  /** @deprecated Use 'Sport & Bewegung' */
  | 'Sport'
  /** @deprecated Use 'Märkte & Feste' (merged with Feste & Brauchtum) */
  | 'Märkte'
  /** @deprecated Use 'Märkte & Feste' (merged with Märkte) */
  | 'Feste & Brauchtum'
  /** @deprecated Use 'Essen & Trinken' */
  | 'Wein & Kulinarik'
  /** @deprecated Use 'Familie & Kinder' */
  | 'Familie'
  /** @deprecated Use 'Natur & Abenteuer' */
  | 'Natur'
  /** @deprecated Use 'Nightlife & Party' */
  | 'Nightlife'
  /** @deprecated Use 'Wissen & Karriere' (merged with Wirtschaft) */
  | 'Bildung'
  /** @deprecated Use 'Wissen & Karriere' (merged with Bildung) */
  | 'Wirtschaft'
  /** @deprecated Use 'Wellness & Spiritualität' (merged with Religion) */
  | 'Gesundheit'
  /** @deprecated Use 'Wellness & Spiritualität' (merged with Gesundheit) */
  | 'Religion';

export type District =
  | 'Neusiedl am See'
  | 'Eisenstadt'
  | 'Mattersburg'
  | 'Oberpullendorf'
  | 'Oberwart'
  | 'Güssing'
  | 'Jennersdorf';
